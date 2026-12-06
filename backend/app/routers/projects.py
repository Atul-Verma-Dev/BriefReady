from __future__ import annotations

from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response

from ..ai import analyze_brief
from ..analysis import build_analysis_view, serialize_project, utc_iso
from ..deps import get_repository, get_session_id
from ..models import AnalyzeRequest, ProjectCreate, ProjectList, ProjectOut, ProjectUpdate
from ..seed import build_demo_projects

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
        "created_at": now,
        "updated_at": now,
    }
    created = await repo.create(record)
    return ProjectOut(**serialize_project(created))


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(
    project_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, project_id, session_id)
    return ProjectOut(**serialize_project(record))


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
        return ProjectOut(**serialize_project(record))

    if fields.get("status") == "accepted" and record.get("status") != "accepted":
        view = build_analysis_view(record)
        if not view:
            raise HTTPException(status_code=409, detail="Analyze the brief before accepting it.")
        if view["missing"]:
            raise HTTPException(
                status_code=409,
                detail="Resolve the missing scope variables before accepting.",
            )
        if view["health_score"] < 68:
            raise HTTPException(
                status_code=409,
                detail="Scope health is too low to accept. Clarify the open questions first.",
            )

    updated = await repo.update(project_id, fields)
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    return ProjectOut(**serialize_project(updated))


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

    # Determinism guard: an unchanged brief must never produce a different score,
    # so re-analyzing identical text returns the stored analysis untouched.
    if previous_analysis and brief == (record.get("brief_text") or "").strip():
        return ProjectOut(**serialize_project(record))

    try:
        analysis = await analyze_brief(
            brief,
            repo=repo,
            brief_words=len(brief.split()),
            previous_state=previous_analysis,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - never 500 the demo on an AI outage
        raise HTTPException(
            status_code=502,
            detail="The extraction engine is unavailable. Try again in a moment.",
        ) from exc

    state = {
        "analysis": analysis,
        # Answers survive a re-analysis instead of being silently discarded.
        "client_answers": previous_state.get("client_answers") or {},
        "client_submission": previous_state.get("client_submission"),
    }
    updated = await repo.update(
        project_id,
        {
            "brief_text": brief,
            "brief_state": state,
            "health_score": analysis["health_score"],
            "status": "drafting" if record.get("status") != "pending_client" else "pending_client",
        },
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    return ProjectOut(**serialize_project(updated))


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
    return ProjectOut(**serialize_project(updated))


@router.post("/{project_id}/accept", response_model=ProjectOut)
async def accept_project(
    project_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, project_id, session_id)
    if record.get("status") == "accepted":
        return ProjectOut(**serialize_project(record))

    view = build_analysis_view(record)
    if not view:
        raise HTTPException(status_code=409, detail="Analyze the brief before accepting it.")
    if view["missing"]:
        raise HTTPException(
            status_code=409,
            detail=f"{len(view['missing'])} missing scope variable(s) must be resolved first.",
        )
    if view["health_score"] < 68:
        raise HTTPException(
            status_code=409,
            detail="Scope health must be at least 68 before the scope can be accepted.",
        )

    updated = await repo.update(project_id, {"status": "accepted"})
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    return ProjectOut(**serialize_project(updated))
