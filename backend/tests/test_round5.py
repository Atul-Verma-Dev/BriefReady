"""Round 5: live Scope Health, the 65 accept gate, and the reopen endpoint.

Every test runs on the in-memory repository with no keys, so the deterministic
engine and the pure scoring function are the code under test.
"""

from __future__ import annotations

import asyncio

from app.analysis import build_analysis_view, compute_health

from .conftest import create_brief, ready_brief

CRITICAL_UNCLEAR = {
    "id": "u-1",
    "label": "Launch date",
    "detail": None,
    "question": "What exact date must this go live?",
    "why": "No date is committed.",
    "severity": "critical",
    "source": None,
    "answer": None,
    "answered_at": None,
}

STALE_FLAG = "Compressed timeline with no fixed launch date"


def _record(answers: dict | None = None, *, missing=None, unclear=None) -> dict:
    return {
        "id": "11111111-1111-4111-8111-111111111111",
        "brief_state": {
            "analysis": {
                "summary": "A test brief.",
                "confirmed": [],
                "unclear": [] if unclear is None else unclear,
                "missing": [] if missing is None else missing,
                "risk_flags": [STALE_FLAG],
                "verdict": "Not signable yet. The launch date is undefined.",
            },
            "client_answers": answers or {},
        },
    }


def test_critical_open_variable_caps_score_below_65():
    record = _record(unclear=[dict(CRITICAL_UNCLEAR)])
    view = build_analysis_view(record)
    assert view is not None
    assert view["health_score"] < 65
    assert view["open_critical"] is True
    assert view["signable"] is False


def test_lifting_the_critical_cap_allows_65_or_more():
    missing = [
        {
            "id": "m-1",
            "label": "Revision cap",
            "detail": None,
            "question": "How many revision rounds are included?",
            "why": "Feedback can expand without a change order.",
            "severity": "high",
            "source": None,
            "answer": None,
            "answered_at": None,
        }
    ]
    record = _record(missing=missing)
    view = build_analysis_view(record)
    assert view is not None
    assert view["open_critical"] is False
    assert view["health_score"] >= 65


def test_resolved_variables_reach_100_and_clear_stale_warnings():
    answers = {
        "u-1": {
            "answer": "Live on 15 March 2027.",
            "answered_at": "2026-12-12T10:00:00+00:00",
        }
    }
    record = _record(answers, unclear=[dict(CRITICAL_UNCLEAR)])
    view = build_analysis_view(record)
    assert view is not None
    assert view["missing"] == [] and view["unclear"] == []
    assert view["health_score"] == 100
    assert view["risk_flags"] == []
    assert view["signable"] is True
    assert view["verdict_live"].startswith("Signable")


def test_compute_health_only_deducts_for_live_state():
    # Stale pass-1 flags never deduct, and no open variable means a clean 100.
    assert compute_health([], [], ["Stale flag one", "Stale flag two"]) == 100
    # One open critical variable holds the score strictly below the 65 line.
    critical = [{"severity": "critical"}]
    assert compute_health(critical, [], []) == 64


def test_accept_is_allowed_at_65_with_no_blocking_variables(client, workspace):
    _, headers = workspace
    brief = create_brief(client, headers)
    state = {
        "analysis": {
            "summary": "Fully specified brief.",
            "confirmed": [
                {
                    "id": "c-1",
                    "label": "Budget",
                    "detail": "$12,000 total.",
                    "question": None,
                    "why": None,
                    "severity": "low",
                    "source": None,
                    "answer": None,
                    "answered_at": None,
                }
            ],
            "unclear": [],
            "missing": [],
            "risk_flags": [],
            "verdict": "Signable.",
        }
    }
    repo = client.app.state.repo
    asyncio.run(repo.update(brief["id"], {"brief_state": state}))

    response = client.post(f"/api/projects/{brief['id']}/accept", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "accepted"
    assert response.json()["analysis"]["health_score"] == 100


def test_accept_below_65_needs_force(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    assert brief["analysis"]["health_score"] < 65

    blocked = client.post(f"/api/projects/{brief['id']}/accept", headers=headers)
    assert blocked.status_code == 409, blocked.text
    detail = blocked.json()["detail"]
    assert detail["blocking"]
    assert detail["code"] == "scope_gate"

    forced = client.post(
        f"/api/projects/{brief['id']}/accept?force=true", headers=headers
    )
    assert forced.status_code == 200, forced.text
    assert forced.json()["status"] == "accepted"


def test_reopen_is_owner_scoped(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    client.post(f"/api/projects/{brief['id']}/decline", headers=headers)

    stranger = "99999999-9999-4999-8999-999999999999"
    response = client.post(
        f"/api/briefs/{brief['id']}/reopen", headers={"X-Session-Id": stranger}
    )
    assert response.status_code == 404


def test_reopen_restores_a_declined_brief(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    client.post(f"/api/projects/{brief['id']}/decline", headers=headers)

    response = client.post(f"/api/briefs/{brief['id']}/reopen", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] in {"pending_client", "drafting"}
    assert body["analysis"]["missing"] or body["analysis"]["unclear"]


def test_reopen_restores_an_accepted_brief_and_keeps_history(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)

    counter = client.post(
        f"/api/briefs/{brief['id']}/negotiation/counter", json={}, headers=headers
    )
    assert counter.status_code == 200, counter.text
    turns_before = len(counter.json()["turns"])

    accepted = client.post(
        f"/api/projects/{brief['id']}/accept?force=true", headers=headers
    )
    assert accepted.status_code == 200, accepted.text

    sow = client.post(f"/api/briefs/{brief['id']}/sow", json={"force": True}, headers=headers)
    assert sow.status_code == 200, sow.text

    reopened = client.post(f"/api/briefs/{brief['id']}/reopen", headers=headers)
    assert reopened.status_code == 200, reopened.text
    body = reopened.json()
    assert body["status"] in {"pending_client", "drafting"}
    assert len(body["turns"]) == turns_before

    latest = client.get(f"/api/briefs/{brief['id']}/sow/latest", headers=headers)
    assert latest.status_code == 200, latest.text
    assert latest.json()["content_hash"] == sow.json()["content_hash"]
