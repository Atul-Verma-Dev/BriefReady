"""Task 1: client replies survive a hard refresh, and the brief stays immutable."""

from __future__ import annotations

import uuid

from .conftest import BRIEF_TEXT, ready_brief


def test_client_reply_is_persisted_and_hydrated(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = brief["client_token"]

    public = client.get(f"/api/qa/{token}")
    assert public.status_code == 200
    assert public.json()["open_count"] > 0

    reply = (
        "The budget is $18,000 in total, with 50% upfront. Launch date is 2027-03-15 and "
        "two revision rounds are included."
    )
    submitted = client.post(f"/api/qa/{token}", json={"reply": reply})
    assert submitted.status_code == 200, submitted.text
    body = submitted.json()
    assert body["score_delta"] > 0
    assert body["turns"][-1]["actor"] == "client"

    # First load, then a second load that stands in for F5.
    first = client.get(f"/api/projects/{brief['id']}", headers=headers).json()
    second = client.get(f"/api/projects/{brief['id']}", headers=headers).json()

    assert len(first["turns"]) == 1
    assert len(second["turns"]) == 1
    assert second["turns"][0]["reply"] == reply
    assert second["health_score"] == first["health_score"]
    assert second["turns"][0]["score_before"] == body["previous_health_score"]


def test_original_brief_is_never_rewritten(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = brief["client_token"]

    client.post(
        f"/api/qa/{token}",
        json={"reply": "Budget is $12,000, 40% deposit, 2027-01-20 launch, one revision round."},
    )

    loaded = client.get(f"/api/projects/{brief['id']}", headers=headers).json()
    assert loaded["brief_text"] == BRIEF_TEXT
    assert "$12,000" not in loaded["brief_text"]


def test_brief_detail_endpoint_is_owner_scoped_and_carries_context(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)

    detail = client.get(f"/api/briefs/{brief['id']}", headers=headers)
    assert detail.status_code == 200
    body = detail.json()
    for key in ("turns", "similar_risks", "memory_status", "sow_version", "concessions"):
        assert key in body

    stranger = {"X-Session-Id": str(uuid.uuid4())}
    assert client.get(f"/api/briefs/{brief['id']}", headers=stranger).status_code == 404


def test_public_link_shows_persisted_history_after_refresh(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = brief["client_token"]
    client.post(f"/api/qa/{token}", json={"reply": "Budget is $9,500 and the deadline is 2026-12-24, with two revision rounds."})

    again = client.get(f"/api/qa/{token}")
    assert again.status_code == 200
    data = again.json()
    assert len(data["turns"]) == 1
    assert data["turns"][0]["actor"] == "client"
    assert "Budget is $9,500" in data["turns"][0]["reply"]
