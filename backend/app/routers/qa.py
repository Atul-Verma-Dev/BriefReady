from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from ..analysis import build_analysis_view, questions_for_client
from ..brief_context import serialize_turn
from ..deps import get_repository
from ..memory import sync_brief_memory
from ..models import QaPreviewRequest, QaReplyRequest
from ..negotiation import (
    anchored_delta_review,
    apply_delta,
    open_items,
    simulate,
)

router = APIRouter()


def _compose(record: dict, payload: QaReplyRequest) -> tuple[str, dict[str, str], str]:
    """One evaluation text for both client modes.

    Structured answers keep their question label in front of the value, so the
    deterministic rules engine classifies them exactly like prose, and the same
    pairs are returned as ``pinned`` so the exact typed answer is what gets
    stored. Quick Reply is passed through unchanged. Either mode may add a note.
    """
    labels = {item["id"]: item["label"] for item in open_items(record)}
    pinned: dict[str, str] = {}
    lines: list[str] = []
    for key, raw in (payload.answers or {}).items():
        text = " ".join(str(raw or "").split()).strip()
        label = labels.get(str(key))
        if not text or not label:
            continue
        pinned[str(key)] = text
        lines.append(f"{label}: {text}")
    if payload.notes.strip():
        lines.append(payload.notes.strip())
    if payload.reply.strip():
        lines.append(payload.reply.strip())
    mode = "structured" if pinned else "quick"
    return "\n".join(lines).strip(), pinned, mode


async def _by_token(repo, token: str) -> dict:
    try:
        UUID(token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="This client link is not valid.") from exc
    record = await repo.get_by_token(token)
    if not record:
        raise HTTPException(status_code=404, detail="This client link is not valid.")
    return record


@router.get("/{token}")
async def get_public_brief(token: str, repo=Depends(get_repository)) -> dict:
    """Unauthenticated client view: questions, persisted turns, pending round.

    No session, no cookie, no owner data. The same UUID link works on every
    refresh and from any device.
    """
    record = await _by_token(repo, token)
    view = build_analysis_view(record)
    if not view:
        raise HTTPException(
            status_code=409,
            detail="This brief is still being scoped. Ask your freelancer to resend the link.",
        )

    state = record.get("brief_state") or {}
    submission = state.get("client_submission") or {}
    accepted = record.get("status") == "accepted"
    questions = questions_for_client(record)
    rows = await repo.list_turns(record["id"])
    submitted_at = (
        submission.get("submitted_at")
        or record.get("client_submitted_at")
        or (record.get("updated_at") if accepted else None)
    )

    return {
        "title": record.get("title") or "Project brief",
        "client_name": record.get("client_name") or "Unnamed client",
        "status": record.get("status") or "drafting",
        "health_score": view["health_score"],
        "questions": questions,
        "total_questions": len(questions),
        "answered_count": sum(1 for question in questions if question.get("answer")),
        "already_submitted": bool(submission) or accepted,
        "submitted_at": submitted_at,
        "turns": [serialize_turn(row) for row in rows],
        "open_items": open_items(record),
        "open_count": len(open_items(record)),
        "pending_round": state.get("pending_round"),
        "concessions": view.get("concessions") or [],
        "accepted": accepted,
    }


@router.post("/{token}/preview")
async def preview_reply(
    token: str,
    payload: QaPreviewRequest,
    repo=Depends(get_repository),
) -> dict:
    """Read-only deterministic simulation. Zero LLM calls, zero writes."""
    record = await _by_token(repo, token)
    view = build_analysis_view(record)
    if not view:
        raise HTTPException(
            status_code=409,
            detail="This brief is still being scoped. Ask your freelancer to resend the link.",
        )
    text, pinned, mode = _compose(record, payload)
    result = simulate(record, text, pinned)
    result["health_score"] = view["health_score"]
    result["mode"] = mode
    return result


@router.post("/{token}")
async def submit_turn(
    token: str,
    payload: QaReplyRequest,
    repo=Depends(get_repository),
) -> dict:
    """One client turn: anchored delta review, persisted, then pause.

    The AI never sends a follow-up round by itself. Only the freelancer decides
    whether the negotiation continues.
    """
    record = await _by_token(repo, token)
    if record.get("status") == "accepted":
        raise HTTPException(
            status_code=409,
            detail="This scope has already been signed. Contact your freelancer for changes.",
        )
    view = build_analysis_view(record)
    if not view:
        raise HTTPException(
            status_code=409,
            detail="This brief is still being scoped. Ask your freelancer to resend the link.",
        )

    before = int(view["health_score"] or 0)
    text, pinned, mode = _compose(record, payload)
    resolved, concessions, engine = await anchored_delta_review(record, text, pinned)
    state, new_view = apply_delta(record, resolved, concessions)
    after = int(new_view["health_score"] or 0)
    stamp = state["negotiation"]["last_client_reply_at"]

    if payload.respondent_email:
        state["client_submission"] = {
            **(state.get("client_submission") or {}),
            "submitted_at": stamp,
            "respondent_email": str(payload.respondent_email),
        }
    else:
        state["client_submission"] = {
            **(state.get("client_submission") or {}),
            "submitted_at": stamp,
        }

    updated = await repo.update(
        record["id"],
        {
            "brief_state": state,
            "health_score": after,
            "client_submitted_at": stamp,
            "status": record.get("status")
            if record.get("status") in ("pending_client", "declined")
            else "pending_client",
        },
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="This client link is no longer active.")

    open_now = open_items(updated)
    resolved_ids = {item["id"] for item in resolved}
    turn = await repo.add_turn(
        record["id"],
        {
            "actor": "client",
            "payload_json": {
                "reply": text,
                "mode": mode,
                "answers": pinned,
                "notes": payload.notes.strip(),
            },
            "note": None,
            "score_before": before,
            "score_after": after,
            "score_delta": after - before,
            "delta_items_json": {
                "resolved": resolved,
                "still_unclear": [
                    {"id": item["id"], "label": item["label"]}
                    for item in open_now
                    if item["id"] not in resolved_ids
                ],
                "concessions": concessions,
            },
        },
    )
    memory_status = await sync_brief_memory(repo, updated)
    rows = await repo.list_turns(record["id"])

    return {
        "health_score": after,
        "previous_health_score": before,
        "score_delta": after - before,
        "resolved": resolved,
        "still_unclear": [
            {"id": item["id"], "label": item["label"]}
            for item in open_now
            if item["id"] not in resolved_ids
        ],
        "concessions": concessions,
        "reopened": new_view.get("reopened") or [],
        "engine": engine,
        "mode": mode,
        "memory_status": memory_status,
        "submitted_at": stamp,
        "turn": serialize_turn(turn),
        "turns": [serialize_turn(row) for row in rows],
        "pending_round": None,
    }
