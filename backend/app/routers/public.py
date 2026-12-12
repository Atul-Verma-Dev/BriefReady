from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from ..analysis import (
    apply_client_answers,
    build_analysis_view,
    questions_for_client,
)
from ..deps import get_repository
from ..memory import sync_brief_memory
from ..models import (
    AnswerResult,
    AnswerSubmission,
    PublicBrief,
    PublicQuestion,
)

router = APIRouter()
# Mounted at /api/projects so the public missing-details endpoint sits beside the
# authenticated project routes without inheriting any session dependency.
details_router = APIRouter()


async def _by_token(repo, token: str) -> dict:
    try:
        UUID(token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="This client link is not valid.") from exc

    record = await repo.get_by_token(token)
    if not record:
        raise HTTPException(status_code=404, detail="This client link is not valid.")
    return record


async def _by_public_id(repo, identifier: str) -> dict:
    """Resolve a client token or a project UUID without requiring a session."""
    record = await repo.get_by_token(identifier)
    if record:
        return record
    try:
        UUID(identifier)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="This client link is not valid.") from exc
    record = await repo.get(identifier)
    if not record:
        raise HTTPException(status_code=404, detail="This client link is not valid.")
    return record


@details_router.get("/{identifier}/missing-details")
async def public_missing_details(identifier: str, repo=Depends(get_repository)) -> dict:
    """Public, read-only view of the missing scope variables for a client link."""
    record = await _by_public_id(repo, identifier)
    view = build_analysis_view(record)
    if not view:
        raise HTTPException(
            status_code=409,
            detail="This brief is still being scoped. Ask your freelancer to resend the link.",
        )
    missing = [
        question for question in questions_for_client(record) if question.get("kind") == "missing"
    ]
    return {
        "project_id": str(record.get("id")),
        "title": record.get("title") or "Project brief",
        "client_name": record.get("client_name") or "Unnamed client",
        "status": record.get("status") or "drafting",
        "health_score": view["health_score"],
        "missing": missing,
        "total_missing": len(missing),
        "answered_count": view["answered_count"],
    }


@router.get("/{token}", response_model=PublicBrief)
async def get_public_brief(token: str, repo=Depends(get_repository)) -> PublicBrief:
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
    answered_count = sum(1 for question in questions if question.get("answer"))

    submitted_at = (
        submission.get("submitted_at")
        or record.get("client_submitted_at")
        or (record.get("updated_at") if accepted else None)
    )

    return PublicBrief(
        title=record.get("title") or "Project brief",
        client_name=record.get("client_name") or "Unnamed client",
        status=record.get("status") or "drafting",
        health_score=view["health_score"],
        questions=[PublicQuestion(**question) for question in questions],
        total_questions=len(questions),
        answered_count=answered_count,
        already_submitted=bool(submission) or accepted,
        submitted_at=submitted_at,
    )


@router.post("/{token}/answers", response_model=AnswerResult)
async def submit_answers(
    token: str,
    payload: AnswerSubmission,
    repo=Depends(get_repository),
) -> AnswerResult:
    record = await _by_token(repo, token)
    if record.get("status") == "accepted":
        raise HTTPException(
            status_code=409,
            detail="This scope has already been signed. Contact your freelancer for changes.",
        )

    previous_view = build_analysis_view(record)
    if not previous_view:
        raise HTTPException(
            status_code=409,
            detail="This brief is still being scoped. Ask your freelancer to resend the link.",
        )

    try:
        state, view = apply_client_answers(
            record,
            payload.answers,
            str(payload.respondent_email) if payload.respondent_email else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    submission = state.get("client_submission") or {}
    submitted_at = str(submission.get("submitted_at"))

    # The original brief stays immutable. Answers live in brief_state and in the
    # negotiation_turns table, so the Live Notebook hydrates on every refresh
    # without appending anything to brief_text.
    updated = await repo.update(
        record["id"],
        {
            "brief_state": state,
            "health_score": view["health_score"],
            "client_submitted_at": submitted_at,
            "status": "pending_client",
        },
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="This client link is no longer active.")

    base = state.get("analysis") or {}
    labels = {
        str(item.get("id")): str(item.get("label") or "Scope detail")
        for kind in ("missing", "unclear")
        for item in base.get(kind, [])
    }
    resolved = [
        {
            "id": key,
            "label": labels[key],
            "commitment": " ".join(str(value).split()).strip(),
        }
        for key, value in payload.answers.items()
        if key in labels and " ".join(str(value).split()).strip()
    ]
    await repo.add_turn(
        record["id"],
        {
            "actor": "client",
            "payload_json": {
                "reply": " | ".join(
                    f"{item['label']}: {item['commitment']}" for item in resolved
                )
            },
            "note": None,
            "score_before": previous_view["health_score"],
            "score_after": view["health_score"],
            "score_delta": view["health_score"] - previous_view["health_score"],
            "delta_items_json": {
                "resolved": resolved,
                "still_unclear": [],
                "concessions": [],
            },
        },
    )
    await sync_brief_memory(repo, updated)

    return AnswerResult(
        health_score=view["health_score"],
        previous_health_score=previous_view["health_score"],
        answered_count=view["answered_count"],
        confirmed_count=len(view["confirmed"]),
        submitted_at=submitted_at,
    )
