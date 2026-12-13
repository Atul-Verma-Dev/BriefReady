from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response

from ..ai import AIRateLimited, AIUnavailable, analyze_brief
from ..analysis import build_analysis_view, serialize_project, utc_iso
from ..brief_context import build_brief_context
from ..deps import get_repository, get_session_id
from ..memory import sync_brief_memory
from ..models import AnalyzeRequest, ProjectCreate, ProjectList, ProjectOut, ProjectUpdate
from ..seed import build_demo_projects
from ..sow_generator import blocking_variables

router = APIRouter()


async def _owned(repo, project_id: str, session_id: str) -> dict:
    """Ownership is the session *or* the verified email it was merged into."""
    try:
        UUID(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="Brief not found in this session.") from exc

    record = await repo.get(project_id)
    if not record:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")

    owner = str(record.get("freelancer_email") or "").strip().lower() or None
    email = (await repo.email_for_session(session_id) or "").strip().lower() or None
    if str(record.get("session_id")) != session_id and not (owner and email and owner == email):
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    return record


async def _out(repo, record: dict | None) -> ProjectOut:
    """One response shape for every single-brief endpoint, with live context."""
    if not record:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    payload = serialize_project(record)
    payload.update(await build_brief_context(repo, record))
    return ProjectOut(**payload)


@router.get("", response_model=ProjectList)
async def list_projects(
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectList:
    email = await repo.email_for_session(session_id)
    records = await repo.list_for_workspace(session_id, email)
    return ProjectList(projects=[serialize_project(record) for record in records])


@router.post("/demo", response_model=ProjectList, status_code=201)
async def load_demo_briefs(
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectList:
    """Opt-in demo data. Nothing is seeded until the user asks for it."""
    email = await repo.email_for_session(session_id)
    existing = await repo.list_for_workspace(session_id, email)
    if existing:
        return ProjectList(projects=[serialize_project(record) for record in existing])

    for record in build_demo_projects(session_id):
        if email:
            record["freelancer_email"] = email
        await repo.create(record)

    records = await repo.list_for_workspace(session_id, email)
    return ProjectList(projects=[serialize_project(record) for record in records])


@router.post("", response_model=ProjectOut, status_code=201)
async def create_project(
    payload: ProjectCreate,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    now = utc_iso()
    owner_email = await repo.email_for_session(session_id)
    record = {
        "id": str(uuid4()),
        "session_id": session_id,
        "freelancer_email": owner_email,
        "title": payload.title,
        "client_name": payload.client_name or "Unnamed client",
        "status": "drafting",
        "client_token": str(uuid4()),
        "brief_text": payload.brief_text,
        "health_score": None,
        "brief_state": {},
        "client_submitted_at": None,
        # A new brief is the most recent one on every device at once.
        "last_opened_at": now,
        "created_at": now,
        "updated_at": now,
    }
    created = await repo.create(record)
    return await _out(repo, created)


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(
    project_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, project_id, session_id)
    return await _out(repo, record)


@router.post("/{project_id}/open")
async def mark_project_opened(
    project_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> dict:
    """Persist "recently opened" across devices. Touches one column only."""
    await _owned(repo, project_id, session_id)
    touched = await repo.touch_opened(project_id)
    if touched is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    return touched


@router.patch("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: str,
    payload: ProjectUpdate,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, project_id, session_id)
    fields = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not fields:
        return await _out(repo, record)

    if fields.get("status") == "accepted" and record.get("status") != "accepted":
        view = build_analysis_view(record)
        if not view:
            raise HTTPException(status_code=409, detail="Analyze the brief before accepting it.")
        if view["missing"]:
            raise HTTPException(
                status_code=409,
                detail="Resolve the missing scope variables before accepting.",
            )
        if view["health_score"] < 65:
            raise HTTPException(
                status_code=409,
                detail="Scope health is too low to accept. Clarify the open questions first.",
            )

    updated = await repo.update(project_id, fields)
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    if fields.get("status"):
        # Only a status change changes the outcome label. Autosave PATCHes the
        # draft text constantly and must never trigger an embedding call.
        await sync_brief_memory(repo, updated)
    return await _out(repo, updated)


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    project_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> Response:
    await _owned(repo, project_id, session_id)
    await repo.delete(project_id)
    return Response(status_code=204)


@router.post("/{project_id}/analyze", response_model=ProjectOut)
async def analyze_project(
    project_id: str,
    payload: AnalyzeRequest | None = None,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, project_id, session_id)
    if record.get("status") == "accepted":
        raise HTTPException(
            status_code=409,
            detail="This scope is already accepted. Re-analyzing would reopen a signed brief.",
        )

    brief = (
        payload.text
        if payload is not None and payload.text is not None
        else record.get("brief_text") or ""
    ).strip()
    if len(brief) < 20:
        raise HTTPException(
            status_code=422,
            detail="Paste at least a sentence or two of the client's brief before analyzing.",
        )

    previous_state = record.get("brief_state") or {}
    previous_analysis = previous_state.get("analysis")
    analyzed_text = previous_state.get("analyzed_text")

    # Determinism guard: only the exact text that produced the stored analysis may
    # skip the model. Comparing against brief_text would be wrong — autosave writes
    # the edited draft into brief_text before the user clicks Re-analyze, so every
    # re-analysis looked "unchanged" and never reached the LLM.
    unchanged = (
        analyzed_text is not None and brief == str(analyzed_text).strip()
    )
    if previous_analysis and unchanged:
        # Cache hit. Returning here means analyze_brief() is never called, and that
        # function owns the only write to the analysis telemetry table — so a repeat
        # click can neither log a fake ~20ms run nor drag the latency average down.
        # The payload carries the original computation time so the UI can say so.
        payload = serialize_project(record)
        view = payload.get("analysis")
        if view:
            original = view.get("latency_ms")
            view["is_cached"] = True
            view["original_latency"] = original
            # Never expose the cache read time as the analysis latency.
            view["latency_ms"] = original
        payload.update(await build_brief_context(repo, record))
        return ProjectOut(**payload)

    try:
        analysis = await analyze_brief(
            brief,
            repo=repo,
            brief_words=len(brief.split()),
        )
    except (AIRateLimited, AIUnavailable):
        # Mapped to 429 / 503 by the handlers in main.py. No partial write has
        # happened yet: the brief row is only updated after a live result.
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - never 500 the demo on an AI outage
        raise HTTPException(
            status_code=502,
            detail="The extraction engine is unavailable. Try again in a moment.",
        ) from exc

    # Re-analysis reads the brief text only. Client replies are never appended to
    # the parse, so the model cannot mine its own answers for new questions. The
    # replies live in negotiation_turns (a separate table, never touched here) and
    # the negotiation memory below is carried over, so nothing is erased.
    state = {
        "analysis": analysis,
        # The exact text this analysis came from, so a later edit is never mistaken
        # for "nothing changed" once autosave has updated brief_text.
        "analyzed_text": brief,
        "client_answers": previous_state.get("client_answers") or {},
        "client_submission": previous_state.get("client_submission"),
        "concessions": previous_state.get("concessions") or [],
        "negotiation": previous_state.get("negotiation"),
        "sow": previous_state.get("sow"),
    }
    # Demotions describe a base-extraction variable by label. Ids are positional,
    # so they are re-linked to the fresh extraction instead of reusing a stale id.
    fresh_confirmed = {
        str(item.get("label") or "").strip().lower(): str(item.get("id"))
        for item in analysis.get("confirmed") or []
        if str(item.get("label") or "").strip()
    }
    demoted: dict[str, Any] = {}
    for entry in (previous_state.get("demoted") or {}).values():
        if not isinstance(entry, dict):
            continue
        label = str(entry.get("label") or "").strip().lower()
        new_id = fresh_confirmed.get(label)
        if new_id:
            demoted[new_id] = {**entry, "id": new_id}
    if demoted:
        state["demoted"] = demoted
    updated = await repo.update(
        project_id,
        {
            "brief_text": brief,
            "brief_state": state,
            "health_score": analysis["health_score"],
            # A declined brief stays archived when it is re-extracted; a client-sent
            # one keeps its portal status. Everything else returns to drafting.
            "status": record.get("status")
            if record.get("status") in ("pending_client", "declined")
            else "drafting",
        },
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    # Index the fresh extraction once. Fail-open: a missing key or a slow
    # embedding API never blocks the analysis response.
    await sync_brief_memory(repo, updated)
    return await _out(repo, updated)


@router.post("/{project_id}/share", response_model=ProjectOut)
async def share_project(
    project_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, project_id, session_id)
    if record.get("status") == "accepted":
        raise HTTPException(
            status_code=409,
            detail="This scope is already signed. The client portal is closed.",
        )
    view = build_analysis_view(record)
    if not view:
        raise HTTPException(
            status_code=409,
            detail="Run the extraction before generating a client Q&A link.",
        )

    updated = await repo.update(project_id, {"status": "pending_client"})
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    return await _out(repo, updated)


@router.post("/{project_id}/accept", response_model=ProjectOut)
async def accept_project(
    project_id: str,
    force: bool = False,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, project_id, session_id)
    if record.get("status") == "accepted":
        return await _out(repo, record)

    view = build_analysis_view(record)
    if not view:
        raise HTTPException(status_code=409, detail="Analyze the brief before accepting it.")

    # force=true is the explicit "absorb the risk" path behind the workspace warning
    # modal, where the freelancer has already been told what is unpriced. The default
    # path keeps the gates, so nothing can bypass them silently. A forced request is
    # never rejected: BriefReady warns, it does not lock the freelancer out.
    if not force:
        blocking = blocking_variables(record)
        if blocking:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": (
                        f"{len(blocking)} blocking reason(s) remain. Confirm the override "
                        "to accept this scope anyway."
                    ),
                    "code": "scope_gate",
                    "health_score": view.get("health_score"),
                    "blocking": blocking,
                    "force_hint": (
                        "Sending force=true records the override and accepts the scope "
                        "with every open variable left unpriced."
                    ),
                },
            )

    # Record the override so historical risk memory can label the outcome
    # "forced" without adding a column.
    state = dict(record.get("brief_state") or {})
    if force:
        state["forced_override"] = True
        state["forced_at"] = utc_iso()

    updated = await repo.update(project_id, {"status": "accepted", "brief_state": state})
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    await sync_brief_memory(repo, updated)
    return await _out(repo, updated)


@router.post("/{project_id}/decline", response_model=ProjectOut)
async def decline_project(
    project_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    """Archive a brief without destroying it: status only, the notebook stays intact."""
    record = await _owned(repo, project_id, session_id)
    if record.get("status") == "declined":
        return await _out(repo, record)

    updated = await repo.update(project_id, {"status": "declined"})
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    await sync_brief_memory(repo, updated)
    return await _out(repo, updated)
