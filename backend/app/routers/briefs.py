from __future__ import annotations

from copy import deepcopy
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from ..analysis import build_analysis_view, serialize_project, utc_iso
from ..brief_context import build_brief_context, serialize_turn
from ..deps import get_repository, get_session_id
from ..memory import owner_key, sync_brief_memory
from ..models import CounterRequest, ProjectOut, SowRequest, SowSnapshotOut
from ..negotiation import open_items
from ..sow_generator import blocking_variables, compile_sow
from .projects import _owned

router = APIRouter()


async def _out(repo: Any, record: dict[str, Any] | None) -> ProjectOut:
    """Serialize a brief and attach its turns, memory and SOW badge."""
    if not record:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    payload = serialize_project(record)
    payload.update(await build_brief_context(repo, record))
    return ProjectOut(**payload)


@router.get("/{brief_id}", response_model=ProjectOut)
async def get_brief(
    brief_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    record = await _owned(repo, brief_id, session_id)
    return await _out(repo, record)


@router.post("/{brief_id}/reopen", response_model=ProjectOut)
async def reopen_brief(
    brief_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    """Return an accepted or declined brief to active review. History is kept."""
    record = await _owned(repo, brief_id, session_id)
    if record.get("status") not in {"accepted", "declined"}:
        return await _out(repo, record)

    view = build_analysis_view(record) or {}
    # Same active convention as the rest of the app: a brief with open questions
    # is waiting on the client, a fully answered one is back in drafting.
    status = (
        "pending_client"
        if (view.get("missing") or view.get("unclear"))
        else "drafting"
    )
    state = deepcopy(record.get("brief_state") or {})
    state["reopened_at"] = utc_iso()
    # Turns, client answers, demotions and SOW snapshots are never removed.
    state.pop("forced_override", None)

    updated = await repo.update(brief_id, {"status": status, "brief_state": state})
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")
    await sync_brief_memory(repo, updated)
    return await _out(repo, updated)


@router.get("/{brief_id}/similar")
async def get_similar(
    brief_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> dict:
    """Owner-scoped cosine search over this workspace's own past briefs."""
    record = await _owned(repo, brief_id, session_id)
    context = await build_brief_context(repo, record)
    return {
        "similar": context["similar_risks"],
        "memory_status": context["memory_status"],
    }


@router.post("/{brief_id}/sow", response_model=SowSnapshotOut)
async def generate_sow(
    brief_id: str,
    payload: SowRequest | None = None,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> SowSnapshotOut:
    """Compile a scope-locked contract behind the exact accept gate."""
    record = await _owned(repo, brief_id, session_id)
    force = bool(payload.force) if payload is not None else False

    view = build_analysis_view(record)
    if not view:
        raise HTTPException(
            status_code=409,
            detail="Analyze the brief before generating a contract.",
        )
    if record.get("status") == "accepted" and not force:
        # A signed scope stays signed; the caller must pass force=true for a
        # revision snapshot.
        pass

    blocking = blocking_variables(record)
    if blocking and not force:
        raise HTTPException(
            status_code=409,
            detail={
                "message": (
                    f"{len(blocking)} unpriced variable(s) block the contract. "
                    "Override to stamp them as explicit exclusions."
                ),
                "code": "scope_gate",
                "health_score": view.get("health_score"),
                "blocking": blocking,
                "force_hint": (
                    "Sending force=true compiles the SOW with an 'Assumed Risks & "
                    "Explicit Exclusions' section naming every open item."
                ),
            },
        )

    latest = await repo.latest_sow(brief_id)
    version = int(latest["version"]) + 1 if latest else 1
    compiled = compile_sow(record, version=version, forced=force)

    snapshot = await repo.save_sow(
        {
            "brief_id": brief_id,
            "owner_id": owner_key(record),
            "version": version,
            "scope_health_score": compiled["scope_health_score"],
            "forced_override": force,
            "unresolved_risks": compiled["unresolved_risks"],
            "markdown": compiled["markdown"],
            "content_hash": compiled["content_hash"],
        }
    )

    state = deepcopy(record.get("brief_state") or {})
    state["sow"] = {
        "version": snapshot["version"],
        "content_hash": snapshot["content_hash"],
        "forced": force,
        "created_at": snapshot["created_at"],
    }
    await repo.update(brief_id, {"brief_state": state})
    return SowSnapshotOut(**snapshot)


@router.get("/{brief_id}/sow/latest", response_model=SowSnapshotOut)
async def latest_sow(
    brief_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> SowSnapshotOut:
    await _owned(repo, brief_id, session_id)
    snapshot = await repo.latest_sow(brief_id)
    if not snapshot:
        raise HTTPException(status_code=404, detail="No contract has been generated yet.")
    return SowSnapshotOut(**snapshot)


@router.get("/{brief_id}/negotiation")
async def get_negotiation(
    brief_id: str,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> dict:
    record = await _owned(repo, brief_id, session_id)
    rows = await repo.list_turns(brief_id)
    state = record.get("brief_state") or {}
    view = build_analysis_view(record) or {}
    return {
        "turns": [serialize_turn(row) for row in rows],
        "open_items": open_items(record),
        "pending_round": state.get("pending_round"),
        "health_score": view.get("health_score"),
        "concessions": view.get("concessions") or [],
    }


@router.post("/{brief_id}/negotiation/counter", response_model=ProjectOut)
async def send_counter_round(
    brief_id: str,
    payload: CounterRequest,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> ProjectOut:
    """Let the freelancer open another round. Nothing is sent automatically."""
    record = await _owned(repo, brief_id, session_id)
    if record.get("status") == "accepted":
        raise HTTPException(
            status_code=409,
            detail="This scope is signed. The negotiation is closed.",
        )
    view = build_analysis_view(record)
    if not view:
        raise HTTPException(
            status_code=409, detail="Analyze the brief before opening a negotiation."
        )

    items = open_items(record)
    wanted = {str(item) for item in payload.target_item_ids}
    # No selection means "every open item": the round is prepared automatically,
    # so the freelancer only has to uncheck the items they want to skip.
    targets = [item for item in items if item["id"] in wanted] if wanted else list(items)
    if not targets:
        targets = list(items)

    note = " ".join(str(payload.note or "").split()).strip()
    stamp = utc_iso()
    state = deepcopy(record.get("brief_state") or {})
    state["pending_round"] = {
        "asked_at": stamp,
        "note": note,
        "item_ids": [item["id"] for item in targets],
    }
    fields: dict[str, Any] = {"brief_state": state}
    if record.get("status") == "drafting":
        fields["status"] = "pending_client"
    updated = await repo.update(brief_id, fields)
    if updated is None:
        raise HTTPException(status_code=404, detail="Brief not found in this session.")

    await repo.add_turn(
        brief_id,
        {
            "actor": "freelancer",
            "payload_json": {"note": note, "item_ids": [i["id"] for i in targets]},
            "note": note or None,
            "score_before": view.get("health_score"),
            "score_after": view.get("health_score"),
            "score_delta": 0,
            "delta_items_json": {"targets": targets, "resolved": [], "concessions": []},
        },
    )
    return await _out(repo, updated)
