"""Round 4: dual-mode Q&A, automatic follow-up, contradiction demotion, re-analyze.

Every test runs on the in-memory repository with no keys, so the deterministic
engine and the rules delta reviewer are the code under test.
"""

from __future__ import annotations

from app.analysis import build_analysis_view
from app.negotiation import _new_scope_concessions, apply_delta

from .conftest import create_brief, raw_record, ready_brief


def share(client, headers, brief_id: str) -> str:
    response = client.post(f"/api/projects/{brief_id}/share", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["client_token"]


def qa_page(client, token: str) -> dict:
    response = client.get(f"/api/qa/{token}")
    assert response.status_code == 200, response.text
    return response.json()


def test_structured_form_and_quick_reply_share_one_path(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = share(client, headers, brief["id"])
    item = qa_page(client, token)["open_items"][0]
    answer = "$18,000 total, 50% upfront and 50% on delivery"

    preview = client.post(
        f"/api/qa/{token}/preview",
        json={"answers": {item["id"]: answer}},
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["mode"] == "structured"
    assert preview.json()["projected_score"] > preview.json()["current_score"]

    submitted = client.post(
        f"/api/qa/{token}",
        json={"answers": {item["id"]: answer}, "notes": "One extra round can be added later."},
    )
    assert submitted.status_code == 200, submitted.text
    body = submitted.json()
    assert body["mode"] == "structured"
    assert body["health_score"] > body["previous_health_score"]
    assert any(entry["id"] == item["id"] for entry in body["resolved"])

    page = qa_page(client, token)
    stored = next(question for question in page["questions"] if question["id"] == item["id"])
    assert stored["answer"] == answer
    assert page["turns"][-1]["reply"].startswith(item["label"])


def test_quick_reply_still_submits_and_previews(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = share(client, headers, brief["id"])
    reply = (
        "The total budget is $18,000. Launch must be 15 March. "
        "Two revision rounds are included and we pay 50% upfront."
    )

    preview = client.post(f"/api/qa/{token}/preview", json={"reply": reply})
    assert preview.status_code == 200, preview.text
    assert preview.json()["mode"] == "quick"
    assert preview.json()["resolved_preview"]

    submitted = client.post(f"/api/qa/{token}", json={"reply": reply})
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["mode"] == "quick"


def test_empty_submission_is_rejected(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = share(client, headers, brief["id"])
    response = client.post(f"/api/qa/{token}", json={"answers": {}, "reply": "", "notes": "  "})
    assert response.status_code == 422


def test_follow_up_round_needs_no_note(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = share(client, headers, brief["id"])
    open_before = qa_page(client, token)["open_items"]

    response = client.post(
        f"/api/briefs/{brief['id']}/negotiation/counter",
        json={},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    turn = response.json()["turns"][-1]
    assert turn["actor"] == "freelancer"
    assert turn["note"] == ""
    assert len(turn["targets"]) == len(open_before)

    page = qa_page(client, token)
    assert page["pending_round"]["note"] == ""
    assert len(page["pending_round"]["item_ids"]) == len(open_before)


def test_follow_up_round_can_skip_items(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = share(client, headers, brief["id"])
    items = qa_page(client, token)["open_items"]
    assert len(items) >= 2
    keep = items[0]

    response = client.post(
        f"/api/briefs/{brief['id']}/negotiation/counter",
        json={"target_item_ids": [keep["id"]], "note": "Only this one for now."},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["turns"][-1]["targets"]] == [keep["id"]]


def test_contradiction_demotes_a_confirmed_variable(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    record = raw_record(client, brief["id"])
    before = build_analysis_view(record)
    target = before["confirmed"][0]

    state, after = apply_delta(
        record,
        [],
        [
            {
                "label": "Platform scope reduced",
                "detail": f"We may not need {target['label']} after all",
                "severity": "high",
                "kind": "contradiction",
                "contradicts_variable_id": target["id"],
            }
        ],
    )

    assert target["id"] in state["demoted"]
    assert after["health_score"] < before["health_score"]
    assert all(item["id"] != target["id"] for item in after["confirmed"])
    reopened = next(item for item in after["unclear"] if item["id"] == target["id"])
    assert reopened["source"] == "contradiction"
    assert reopened["question"].startswith("Client indicated")
    assert after["reopened"][0]["id"] == target["id"]


def test_contradiction_matches_by_label_without_an_id(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    record = raw_record(client, brief["id"])
    target = build_analysis_view(record)["confirmed"][0]

    state, after = apply_delta(
        record,
        [],
        [
            {
                "label": target["label"],
                "detail": "Not needed any more",
                "severity": "medium",
                "kind": "contradiction",
            }
        ],
    )

    assert target["id"] in state["demoted"]
    assert any(item["id"] == target["id"] for item in after["unclear"])


def test_deterministic_reply_demotes_the_platform_variable(client, workspace):
    _, headers = workspace
    brief = ready_brief(
        client,
        headers,
        title="Platforms brief",
        text=(
            "We need a booking app for iOS and Android with profiles and chat. "
            "Budget is flexible and launch should be soon."
        ),
    )
    record = raw_record(client, brief["id"])
    before = build_analysis_view(record)

    concessions = _new_scope_concessions("We may not need the iOS app after all.")
    assert concessions and concessions[0]["kind"] == "contradiction"

    state, after = apply_delta(record, [], concessions)
    # The rules engine matched the confirmed platform fact without the model.
    assert state["demoted"], before["confirmed"]
    reopened = after["reopened"][0]
    assert reopened["id"] in state["demoted"]
    assert after["health_score"] < before["health_score"]
    reopened_item = next(item for item in after["unclear"] if item["id"] == reopened["id"])
    assert reopened_item["source"] == "contradiction"


def test_resolved_answer_is_stored_and_exposed(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = share(client, headers, brief["id"])
    item = qa_page(client, token)["open_items"][0]

    client.post(f"/api/qa/{token}", json={"answers": {item["id"]: "Confirmed by the client"}})
    record = raw_record(client, brief["id"])
    view = build_analysis_view(record)
    confirmed = next(entry for entry in view["confirmed"] if entry["id"] == item["id"])
    assert confirmed["resolved_value"] == "Confirmed by the client"
    assert confirmed["detail"] == "Confirmed by the client"
    assert any(entry["id"] == item["id"] for entry in view["clarifications"])


def test_reanalyze_keeps_replies_and_parses_the_original_text(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    token = share(client, headers, brief["id"])
    item = qa_page(client, token)["open_items"][0]
    answer = "Seventeen thousand, fixed"
    client.post(f"/api/qa/{token}", json={"answers": {item["id"]: answer}})

    before = raw_record(client, brief["id"])
    assert before["brief_state"]["client_answers"]

    response = client.post(
        f"/api/projects/{brief['id']}/analyze",
        json={"text": brief["brief_text"]},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["brief_text"] == brief["brief_text"]
    assert answer not in body["brief_text"]
    assert len(body["turns"]) == 1
    assert body["analysis"]["clarifications"]

    after = raw_record(client, brief["id"])
    assert after["brief_state"]["client_answers"] == before["brief_state"]["client_answers"]
    assert after["brief_state"]["analyzed_text"] == brief["brief_text"].strip()
