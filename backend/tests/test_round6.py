"""Round 6: brief limit, uncut Gemini prompt, embedding slices, 429/503 gate."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import httpx
import pytest

from app import ai
from app.memory import build_embedding_text
from app.models import AIExtraction
from app.routers import projects as projects_router
from tests.conftest import create_brief


def _settings(**overrides):
    base = {
        "groq_api_key": "",
        "gemini_api_key": "",
        "environment": "development",
        "groq_model": "openai/gpt-oss-20b",
        "gemini_model": "gemini-3.5-flash-lite",
        "embedding_model": "gemini-embedding-2",
    }
    base.update(overrides)
    return SimpleNamespace(**base)


def _extraction() -> AIExtraction:
    return AIExtraction(
        summary="A detailed brief with a fixed budget and a fixed date.",
        confirmed=[{"label": "Budget", "detail": "A fixed fee of three thousand dollars."}],
        unclear=[],
        missing=[],
        risk_flags=["Tight launch window"],
        verdict="Signable, once the revision cap is written down.",
    )


LONG_BRIEF = ("We need a booking app with profiles, payments and chat. " * 500)  # ~30,500 chars


def _run(coro):
    return asyncio.run(coro)


# ── Brief length ────────────────────────────────────────────────────────────


def test_300k_brief_is_accepted_and_300001_rejected(client, workspace):
    _, headers = workspace
    create_brief(client, headers, text="x " * 150000)  # exactly 300,000 chars

    too_long = client.post(
        "/api/projects",
        json={"title": "Huge", "brief_text": "x" * 300001},
        headers=headers,
    )
    assert too_long.status_code == 422


# ── Extraction routing, no 12k truncation ───────────────────────────────────


def test_long_brief_goes_to_gemini_uncut(monkeypatch):
    monkeypatch.setattr(ai, "settings", _settings(groq_api_key="test", gemini_api_key="test"))
    calls = {"groq": 0, "gemini": []}
    events: list[dict] = []

    async def fake_groq(brief):
        calls["groq"] += 1
        raise AssertionError("Groq must not run above the 18,000 char budget")

    async def fake_gemini(brief):
        calls["gemini"].append(brief)
        return _extraction(), "gemini-3.5-flash-lite", 0

    async def fake_event(repo, **kwargs):
        events.append(kwargs)

    monkeypatch.setattr(ai, "_groq_extract", fake_groq)
    monkeypatch.setattr(ai, "_gemini_extract", fake_gemini)
    monkeypatch.setattr(ai, "record_analysis_event", fake_event)

    assert len(LONG_BRIEF) > 18000
    result = _run(ai.analyze_brief(LONG_BRIEF))

    assert result["engine"] == "gemini"
    assert calls["groq"] == 0
    # The whole brief reaches the model: no 12,000 character cut.
    assert calls["gemini"] == [LONG_BRIEF.strip()]
    assert events[-1]["engine"] == "gemini"


def test_mid_size_brief_reaches_groq_uncut(monkeypatch):
    monkeypatch.setattr(ai, "settings", _settings(groq_api_key="test", gemini_api_key="test"))
    seen: list[str] = []

    async def fake_groq(brief):
        seen.append(brief)
        return _extraction(), "openai/gpt-oss-20b", 0, False

    async def fake_event(repo, **kwargs):
        return None

    monkeypatch.setattr(ai, "_groq_extract", fake_groq)
    monkeypatch.setattr(ai, "record_analysis_event", fake_event)

    brief = "P" * 15000
    _run(ai.analyze_brief(brief))
    assert seen == [brief]


# ── Embedding slices ────────────────────────────────────────────────────────


def test_embedding_text_is_untouched_below_the_cap():
    text = "A short brief about a booking app."
    assert build_embedding_text(text) == text


def test_embedding_text_slices_start_middle_bottom():
    text = "start-" + ("a" * 30000) + "-center-" + ("b" * 30000) + "-end"
    sliced = build_embedding_text(text)

    assert sliced.startswith("start-")
    assert sliced.endswith("-end")
    assert "-center-" in sliced
    assert 24000 <= len(sliced) <= 24100
    assert sliced.count("[...]") == 2


def test_embedding_text_keeps_dense_urls_inside_the_cap():
    text = ("https://example.com/very/long/path?" + "x" * 400 + " ") * 200
    sliced = build_embedding_text(text)
    assert len(sliced) <= 24100


# ── Live gate: 429 / 503, no rules fallback ─────────────────────────────────


def test_live_429_raises_rate_limit_and_writes_no_rules_event(monkeypatch):
    monkeypatch.setattr(ai, "settings", _settings(gemini_api_key="test"))
    events: list[dict] = []

    async def fake_gemini(brief):
        raise ai.AIRateLimited(7)

    async def fake_event(repo, **kwargs):
        events.append(kwargs)

    def no_rules(*args, **kwargs):
        raise AssertionError("briefready-rules-v1 must never run in live mode")

    monkeypatch.setattr(ai, "_gemini_extract", fake_gemini)
    monkeypatch.setattr(ai, "record_analysis_event", fake_event)
    monkeypatch.setattr(ai, "heuristic_extraction", no_rules)

    with pytest.raises(ai.AIRateLimited) as caught:
        _run(ai.analyze_brief(LONG_BRIEF))

    assert caught.value.retry_after == 7
    assert all(event.get("model") != "briefready-rules-v1" for event in events)


def test_live_non_429_failure_raises_unavailable_without_rules(monkeypatch):
    monkeypatch.setattr(ai, "settings", _settings(environment="production"))
    events: list[dict] = []

    async def fake_event(repo, **kwargs):
        events.append(kwargs)

    def no_rules(*args, **kwargs):
        raise AssertionError("briefready-rules-v1 must never run in production")

    monkeypatch.setattr(ai, "record_analysis_event", fake_event)
    monkeypatch.setattr(ai, "heuristic_extraction", no_rules)

    with pytest.raises(ai.AIUnavailable) as caught:
        _run(ai.analyze_brief("A short brief about a booking app for dog walkers."))

    assert caught.value.retry_after == 10
    assert events == []


def test_keyless_development_still_uses_the_rules_engine(monkeypatch):
    monkeypatch.setattr(ai, "settings", _settings())
    monkeypatch.setattr(ai, "record_analysis_event", lambda repo, **kwargs: _noop())

    result = _run(ai.analyze_brief(LONG_BRIEF))
    assert result["engine"] == "heuristic"
    assert result["model"] == "briefready-rules-v1"


async def _noop():
    return None


def test_analyze_endpoint_maps_rate_limit_to_429(client, workspace, monkeypatch):
    _, headers = workspace
    brief = create_brief(client, headers)

    async def rate_limited(*args, **kwargs):
        raise ai.AIRateLimited(9)

    monkeypatch.setattr(projects_router, "analyze_brief", rate_limited)

    response = client.post(f"/api/projects/{brief['id']}/analyze", json={}, headers=headers)
    assert response.status_code == 429
    assert response.headers["retry-after"] == "9"
    body = response.json()
    assert body["retry_after_seconds"] == 9
    assert "try again later" in body["detail"].lower()


def _fake_429(headers=None, body=None) -> httpx.Response:
    return httpx.Response(status_code=429, headers=headers, json=body)


def test_retry_after_header_wins():
    response = _fake_429(headers={"Retry-After": "12"})
    assert ai.parse_rate_limit(response) == (12, "minute")


def test_retry_info_retry_delay_rounds_up():
    response = _fake_429(
        body={
            "error": {
                "details": [
                    {
                        "@type": "type.googleapis.com/google.rpc.RetryInfo",
                        "retryDelay": "34.4s",
                    }
                ]
            }
        }
    )
    assert ai.parse_rate_limit(response) == (35, "minute")


def test_daily_quota_failure_sets_day_scope():
    response = _fake_429(
        body={
            "error": {
                "details": [
                    {
                        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                        "violations": [
                            {
                                "quotaId": "GenerateRequestsPerDayPerProjectPerModel",
                                "description": "Daily limit reached.",
                            }
                        ],
                    }
                ]
            }
        }
    )
    assert ai.parse_rate_limit(response) == (60, "day")


def test_missing_metadata_defaults_and_clamps():
    assert ai.parse_rate_limit(_fake_429()) == (20, "minute")
    assert ai.parse_rate_limit(_fake_429(headers={"Retry-After": "0.2"})) == (5, "minute")
    assert ai.parse_rate_limit(_fake_429(headers={"Retry-After": "9999"})) == (90, "minute")


def test_daily_rate_limit_reaches_the_handler(client, workspace, monkeypatch):
    _, headers = workspace
    brief = create_brief(client, headers)

    async def daily(*args, **kwargs):
        raise ai.AIRateLimited(60, "day")

    monkeypatch.setattr(projects_router, "analyze_brief", daily)

    response = client.post(f"/api/projects/{brief['id']}/analyze", json={}, headers=headers)
    assert response.status_code == 429
    assert response.headers["retry-after"] == "60"
    body = response.json()
    assert body["quota_scope"] == "day"
    assert body["retry_after_seconds"] == 60
    assert "daily" in body["detail"].lower()


def test_analyze_endpoint_maps_outage_to_503(client, workspace, monkeypatch):
    _, headers = workspace
    brief = create_brief(client, headers)

    async def down(*args, **kwargs):
        raise ai.AIUnavailable()

    monkeypatch.setattr(projects_router, "analyze_brief", down)

    response = client.post(f"/api/projects/{brief['id']}/analyze", json={}, headers=headers)
    assert response.status_code == 503
    assert response.json()["retry_after_seconds"] == 10
