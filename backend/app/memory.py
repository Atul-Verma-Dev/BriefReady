"""Historical risk memory: Gemini embeddings in pgvector, fail-open.

Product rule: nothing is ever pre-seeded. A workspace starts clean and the
memory grows only from briefs the freelancer really created, analyzed,
accepted, forced or declined.

Every call here is best-effort. A missing key, a rate limit or a timeout can
never break brief creation, analysis or Q&A.
"""

from __future__ import annotations

import logging
import math
from typing import Any

import httpx

from .analysis import build_analysis_view
from .config import settings

logger = logging.getLogger(__name__)

EMBEDDING_DIM = 768
EMBEDDING_TIMEOUT_SECONDS = 5.0
MIN_SIMILARITY = 0.70
SIMILAR_LIMIT = 3
# gemini-embedding-2 accepts 8,192 tokens per request on a 30K TPM quota.
# 24,000 characters of prose (with URLs and dense punctuation) stays inside it.
MAX_EMBEDDING_CHARS = 24000
EMBEDDING_SLICE_CHARS = 8000
EMBEDDING_SLICE_JOIN = "\n\n[...]\n\n"

_GEMINI_EMBED_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/{model}:embedContent"
)


def embedding_enabled() -> bool:
    """Both the key and the model name must come from the environment."""
    return bool(settings.gemini_api_key and settings.embedding_model)


def build_embedding_text(text: str) -> str:
    """Fit the text into one embedding request without losing the tail.

    Short text is embedded as-is. Long text becomes a start + middle + bottom
    slice: the intro, the core features and the pricing/timeline tail. The main
    LLM prompt and the stored brief_text are never shortened.
    """
    clean = (text or "").strip()
    if len(clean) <= MAX_EMBEDDING_CHARS:
        return clean

    size = EMBEDDING_SLICE_CHARS
    start = clean[:size]
    middle_start = max(0, (len(clean) // 2) - (size // 2))
    middle = clean[middle_start : middle_start + size]
    bottom = clean[-size:]
    parts: list[str] = []
    for part in (start, middle, bottom):
        if part and part not in parts:
            parts.append(part)
    return EMBEDDING_SLICE_JOIN.join(parts)


def _l2_normalise(values: list[float]) -> list[float]:
    magnitude = math.sqrt(sum(value * value for value in values))
    if not magnitude:
        return values
    return [value / magnitude for value in values]


def cosine_similarity(left: list[float], right: list[float]) -> float:
    if not left or not right or len(left) != len(right):
        return 0.0
    dot = sum(a * b for a, b in zip(left, right))
    left_norm = math.sqrt(sum(a * a for a in left))
    right_norm = math.sqrt(sum(b * b for b in right))
    if not left_norm or not right_norm:
        return 0.0
    return dot / (left_norm * right_norm)


async def embed_text(text: str) -> tuple[list[float] | None, str]:
    """Embed text with the env-configured model. Returns (vector, status).

    status: "ok" | "degraded" | "unavailable". Never raises.
    """
    clean = (text or "").strip()
    if not clean:
        return None, "unavailable"
    if not embedding_enabled():
        return None, "unavailable"

    model = settings.embedding_model
    payload = {
        "model": f"models/{model}",
        "content": {"parts": [{"text": build_embedding_text(clean)}]},
        "outputDimensionality": EMBEDDING_DIM,
    }
    try:
        async with httpx.AsyncClient(timeout=EMBEDDING_TIMEOUT_SECONDS) as client:
            response = await client.post(
                _GEMINI_EMBED_URL.format(model=model),
                headers={
                    "x-goog-api-key": settings.gemini_api_key or "",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
    except Exception as exc:  # noqa: BLE001 - memory must never break a core flow
        logger.warning("Embedding request failed for %s: %s", model, exc)
        return None, "degraded"

    if response.status_code >= 400:
        logger.warning(
            "Embedding API returned HTTP %s for %s: %s",
            response.status_code,
            model,
            response.text[:200],
        )
        return None, "degraded"

    try:
        values = response.json()["embedding"]["values"]
    except (KeyError, TypeError, ValueError) as exc:
        logger.warning("Embedding response shape was unexpected: %s", exc)
        return None, "degraded"

    vector: list[float] = []
    for value in values:
        try:
            vector.append(float(value))
        except (TypeError, ValueError):
            return None, "degraded"
    if len(vector) != EMBEDDING_DIM:
        logger.warning(
            "Embedding returned %s dimensions, expected %s", len(vector), EMBEDDING_DIM
        )
        return None, "degraded"
    return _l2_normalise(vector), "ok"


def owner_key(record: dict[str, Any]) -> str:
    """Email when the workspace is claimed, session UUID otherwise."""
    email = str(record.get("freelancer_email") or "").strip().lower()
    return email or str(record.get("session_id") or "")


def _outcome(record: dict[str, Any]) -> str:
    status = str(record.get("status") or "drafting")
    if status == "accepted":
        state = record.get("brief_state") or {}
        return "forced" if state.get("forced_override") else "accepted"
    if status == "declined":
        return "declined"
    return "open"


def _pillars(record: dict[str, Any]) -> dict[str, list[str]]:
    view = build_analysis_view(record) or {}
    return {
        "missing": [str(item.get("label") or "") for item in view.get("missing", [])][:8],
        "unclear": [str(item.get("label") or "") for item in view.get("unclear", [])][:8],
        "risk_flags": [str(flag) for flag in view.get("risk_flags", [])][:8],
    }


async def sync_brief_memory(repo: Any, record: dict[str, Any] | None) -> str:
    """Upsert this brief's embedding + outcome metadata. Returns the status."""
    if repo is None or not record:
        return "unavailable"
    if not embedding_enabled():
        return "unavailable"

    brief_id = str(record.get("id") or "")
    if not brief_id:
        return "unavailable"

    view = build_analysis_view(record)
    if not view:
        return "degraded"

    text = "\n".join(
        part
        for part in (
            str(record.get("title") or ""),
            str(record.get("client_name") or ""),
            str(record.get("brief_text") or ""),
        )
        if part
    )
    vector, status = await embed_text(text)
    if vector is None:
        return status

    try:
        await repo.upsert_embedding(
            {
                "brief_id": brief_id,
                "owner_id": owner_key(record),
                "embedding": vector,
                "outcome_status": _outcome(record),
                "risk_score": view.get("health_score"),
                "risk_pillars": _pillars(record),
                "brief_title": str(record.get("title") or "Untitled brief"),
            }
        )
    except Exception as exc:  # noqa: BLE001 - a missing vector table is not fatal
        logger.warning("Could not store the embedding for %s: %s", brief_id, exc)
        return "degraded"
    return "ok"


async def similar_risks(
    repo: Any, record: dict[str, Any], limit: int = SIMILAR_LIMIT
) -> list[dict[str, Any]]:
    """Top matches above 70%, prioritising declined / forced / low-health briefs."""
    if repo is None or not embedding_enabled():
        return []
    brief_id = str(record.get("id") or "")
    if not brief_id:
        return []
    try:
        rows = await repo.similar_briefs(
            owner_key(record), brief_id, limit=limit, min_similarity=MIN_SIMILARITY
        )
    except Exception as exc:  # noqa: BLE001 - similarity is a bonus, never a blocker
        logger.warning("Similar-brief lookup failed for %s: %s", brief_id, exc)
        return []

    current = _pillars(record)
    current_labels = {
        label.lower()
        for label in current["missing"] + current["unclear"] + current["risk_flags"]
        if label
    }

    matches: list[dict[str, Any]] = []
    for row in rows:
        pillars = row.get("risk_pillars") or {}
        if isinstance(pillars, str):
            pillars = {}
        past_labels: list[str] = []
        for key in ("missing", "unclear", "risk_flags"):
            for label in pillars.get(key) or []:
                text = str(label or "").strip()
                if text and text.lower() not in {item.lower() for item in past_labels}:
                    past_labels.append(text)
        overlap = [label for label in past_labels if label.lower() in current_labels]
        matches.append(
            {
                "brief_id": str(row.get("brief_id")),
                "title": str(row.get("brief_title") or "Untitled brief"),
                "outcome_status": str(row.get("outcome_status") or "open"),
                "risk_score": row.get("risk_score"),
                "similarity": round(float(row.get("similarity") or 0.0), 4),
                "match_percent": int(round(float(row.get("similarity") or 0.0) * 100)),
                "overlapping_pillars": overlap[:4],
            }
        )
    return matches
