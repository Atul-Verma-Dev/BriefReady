"""Task 4: pgvector risk memory is fail-open, owner-scoped and never pre-seeded."""

from __future__ import annotations

import uuid
from types import SimpleNamespace

from app import brief_context, memory

from .conftest import ready_brief


def test_embedding_fails_open_without_a_key():
    vector, status = __import__("asyncio").run(memory.embed_text("anything"))
    assert vector is None
    assert status == "unavailable"


def test_new_workspace_is_clean_and_reports_unavailable(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)

    detail = client.get(f"/api/projects/{brief['id']}", headers=headers).json()
    assert detail["memory_status"] == "unavailable"
    assert detail["similar_risks"] == []
    assert client.get("/api/projects", headers=headers).json()["projects"], "the brief exists"


def test_similar_risks_are_owner_scoped_and_prioritised(client, workspace, monkeypatch):
    # Turn the memory feature on with a deterministic vector per text.
    fake_settings = SimpleNamespace(gemini_api_key="test", embedding_model="test-model")
    monkeypatch.setattr(memory, "settings", fake_settings)
    monkeypatch.setattr(brief_context, "embedding_enabled", lambda: True)

    async def fake_embed(text: str):
        lowered = (text or "").lower()
        if "rover" in lowered:
            return [1.0, 0.0, 0.0], "ok"
        if "stripe" in lowered:
            return [0.98, 0.1, 0.0], "ok"
        return [0.0, 1.0, 0.0], "ok"

    monkeypatch.setattr(memory, "embed_text", fake_embed)

    _, headers = workspace
    first = ready_brief(client, headers, title="Rover clone", text="A simple clone of Rover with payments and chat please.")
    second = ready_brief(client, headers, title="Stripe clone", text="A simple clone of Stripe with billing and invoices please.")

    # Both got indexed on analysis.
    detail = client.get(f"/api/projects/{second['id']}", headers=headers).json()
    assert detail["memory_status"] == "ok"

    similar = client.get(f"/api/briefs/{second['id']}/similar", headers=headers)
    assert similar.status_code == 200
    matches = similar.json()["similar"]
    assert matches, "the near-identical past brief should match"
    assert matches[0]["brief_id"] == first["id"]
    assert matches[0]["match_percent"] >= 70

    # A different workspace must never see another owner's history.
    other_session = str(uuid.uuid4())
    other_headers = {"X-Session-Id": other_session}
    other = ready_brief(client, other_headers, title="Rover clone again", text="A simple clone of Rover with payments and chat please.")
    other_similar = client.get(f"/api/briefs/{other['id']}/similar", headers=other_headers)
    assert other_similar.json()["similar"] == []


def test_declined_history_is_prioritised(client, workspace, monkeypatch):
    fake_settings = SimpleNamespace(gemini_api_key="test", embedding_model="test-model")
    monkeypatch.setattr(memory, "settings", fake_settings)
    monkeypatch.setattr(brief_context, "embedding_enabled", lambda: True)

    async def fake_embed(text: str):
        return [1.0, 0.0], "ok"

    monkeypatch.setattr(memory, "embed_text", fake_embed)

    _, headers = workspace
    accepted = ready_brief(client, headers, title="Accepted brief", text="A simple clone of Rover with payments and chat please.")
    declined = ready_brief(client, headers, title="Declined brief", text="A simple clone of Rover with payments and chat please.")
    target = ready_brief(client, headers, title="New brief", text="A simple clone of Rover with payments and chat please.")

    client.post(f"/api/projects/{declined['id']}/decline", headers=headers)

    matches = client.get(f"/api/briefs/{target['id']}/similar", headers=headers).json()["similar"]
    assert matches
    assert matches[0]["brief_id"] == declined["id"]
    assert matches[0]["outcome_status"] == "declined"
    assert any(match["brief_id"] == accepted["id"] for match in matches)
