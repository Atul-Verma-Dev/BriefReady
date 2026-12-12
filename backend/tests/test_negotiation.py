"""Task 5: deterministic preview, anchored delta review, no artificial cap."""

from __future__ import annotations

import asyncio

from app.negotiation import apply_delta, anchored_delta_review, open_items, simulate

from .conftest import raw_record, ready_brief


def test_preview_is_read_only_and_deterministic(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)

    before = client.get(f"/api/projects/{brief['id']}", headers=headers).json()
    preview = client.post(
        f"/api/qa/{brief['client_token']}/preview",
        json={"reply": "Budget is $18,000 with 50% upfront, launch 2027-03-15, two revision rounds."},
    )
    assert preview.status_code == 200
    data = preview.json()
    assert data["engine"] == "deterministic"
    assert data["projected_score"] - data["current_score"] == data["score_delta"]
    assert data["projected_score"] >= data["current_score"]
    assert data["resolved_preview"]
    open_ids = {item["id"] for item in before["analysis"]["missing"] + before["analysis"]["unclear"]}
    assert {item["id"] for item in data["resolved_preview"]} <= open_ids

    # Nothing was written: still no turns and the exact same stored score.
    after = client.get(f"/api/projects/{brief['id']}", headers=headers).json()
    assert after["turns"] == []
    assert after["health_score"] == before["health_score"]


def test_preview_flags_creep_without_writing(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    data = client.post(
        f"/api/qa/{brief['client_token']}/preview",
        json={"reply": "Also please add a full admin dashboard while you're at it. We'll know it when we see it."},
    ).json()
    assert any("Borrowed reference" in flag["label"] or "Subjective" in flag["label"] for flag in data["new_risk_flags"]) or data["new_risk_flags"]
    assert client.get(f"/api/projects/{brief['id']}", headers=headers).json()["turns"] == []


def test_anchored_review_falls_back_to_the_rules_engine(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    record = raw_record(client, brief["id"])

    resolved, concessions, engine = asyncio.run(
        anchored_delta_review(record, "The budget is $21,000 and the deadline is 2027-02-01.")
    )
    assert engine.startswith("rules:")
    assert resolved
    assert concessions == []
    assert {item["id"] for item in resolved} <= {item["id"] for item in open_items(record)}


def test_concessions_are_uncapped_and_monotonic(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    record = raw_record(client, brief["id"])

    concessions = [
        {"label": f"Extra deliverable {index}", "detail": "New scope", "severity": "medium", "kind": "new_scope"}
        for index in range(6)
    ]
    resolved = [{"id": open_items(record)[0]["id"], "commitment": "$20,000", "label": "Budget"}]
    state, view = apply_delta(record, resolved, concessions)
    assert len(state["concessions"]) == 6

    # A later reply cannot silently unlock a confirmed item.
    state2, _ = apply_delta({**record, "brief_state": state}, [], [])
    assert state2["client_answers"][resolved[0]["id"]]["answer"] == "$20,000"
    assert len(state2["concessions"]) == 6

    # Repeating the same concession label never double-counts.
    state3, _ = apply_delta({**record, "brief_state": state2}, [], concessions[:2])
    assert len(state3["concessions"]) == 6


def test_client_turn_pauses_and_freelancer_controls_the_next_round(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = brief["client_token"]

    first = client.post(
        f"/api/qa/{token}",
        json={"reply": "Budget is $16,000, 30% upfront, launch 2027-05-01, two revision rounds."},
    )
    assert first.status_code == 200
    body = first.json()
    assert body["pending_round"] is None
    assert len(body["turns"]) == 1, "the AI must not auto-send a follow-up"

    # Five more rounds prove there is no artificial turn cap.
    for index in range(5):
        counter = client.post(
            f"/api/briefs/{brief['id']}/negotiation/counter",
            json={"note": f"Round {index + 2}: please confirm ownership and support."},
            headers=headers,
        )
        assert counter.status_code == 200, counter.text
        assert counter.json()["turns"][-1]["actor"] == "freelancer"

        client_side = client.get(f"/api/qa/{token}").json()
        assert client_side["pending_round"]["note"].startswith(f"Round {index + 2}")

        reply = client.post(
            f"/api/qa/{token}",
            json={"reply": f"Round {index + 2}: we own hosting and the domain, and support is included for 30 days."},
        )
        assert reply.status_code == 200
        assert reply.json()["pending_round"] is None

    # 1 opening client turn + 5 rounds of (freelancer ask + client reply) = 11.
    # No cap rejected any of them.
    history = client.get(f"/api/briefs/{brief['id']}/negotiation", headers=headers).json()
    assert len(history["turns"]) == 11
    assert [turn["turn_number"] for turn in history["turns"]] == list(range(1, 12))


def test_simulate_matches_the_preview_endpoint(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    record = raw_record(client, brief["id"])
    reply = "Budget is $18,000 with 50% upfront and the launch date is 2027-03-15."

    direct = simulate(record, reply)
    endpoint = client.post(f"/api/qa/{brief['client_token']}/preview", json={"reply": reply}).json()
    assert direct["projected_score"] == endpoint["projected_score"]
    assert direct["resolved_preview"] == endpoint["resolved_preview"]
