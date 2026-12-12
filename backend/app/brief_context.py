"""Compact brief context shared by every single-brief API response.

The Live Notebook, the negotiation timeline, the risk-memory panel and the SOW
badge all read from here. Two small queries per response, no LLM call, so a hard
browser refresh always rebuilds the same screen.
"""

from __future__ import annotations

from typing import Any

from .analysis import build_analysis_view
from .memory import embedding_enabled, similar_risks

_EMPTY = {
    "turns": [],
    "similar_risks": [],
    "memory_status": "unavailable",
    "sow_version": None,
    "concessions": [],
}


def serialize_turn(row: dict[str, Any]) -> dict[str, Any]:
    payload = row.get("payload_json") or {}
    delta = row.get("delta_items_json") or {}
    if not isinstance(payload, dict):
        payload = {}
    if not isinstance(delta, dict):
        delta = {}
    return {
        "id": row.get("id"),
        "turn_number": row.get("turn_number"),
        "actor": row.get("actor") or "client",
        "note": row.get("note") or "",
        "reply": payload.get("reply") or "",
        "score_before": row.get("score_before"),
        "score_after": row.get("score_after"),
        "score_delta": row.get("score_delta"),
        "resolved": delta.get("resolved") or [],
        "still_unclear": delta.get("still_unclear") or [],
        "concessions": delta.get("concessions") or [],
        "targets": delta.get("targets") or [],
        "created_at": row.get("created_at"),
    }


async def build_brief_context(repo: Any, record: dict[str, Any] | None) -> dict[str, Any]:
    if not record:
        return dict(_EMPTY)

    brief_id = str(record.get("id") or "")
    state = record.get("brief_state") or {}
    view = build_analysis_view(record) or {}

    try:
        rows = await repo.list_turns(brief_id)
    except Exception:  # noqa: BLE001 - a missing table must not break the workspace
        rows = []

    sow = state.get("sow") if isinstance(state.get("sow"), dict) else {}
    status = "unavailable"
    if embedding_enabled() and getattr(repo, "vectors_enabled", True):
        try:
            status = "ok" if await repo.has_embedding(brief_id) else "degraded"
        except Exception:  # noqa: BLE001 - a missing vector table is not fatal
            status = "degraded"

    return {
        "turns": [serialize_turn(row) for row in rows],
        "similar_risks": await similar_risks(repo, record),
        "memory_status": status,
        "sow_version": sow.get("version") if sow else None,
        "concessions": view.get("concessions") or [],
    }
