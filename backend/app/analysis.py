from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
from typing import Any


def utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def compute_health(
    missing: list[dict[str, Any]] | None = None,
    unclear: list[dict[str, Any]] | None = None,
    risk_flags: list[str] | None = None,
) -> int:
    """A transparent, risk-weighted health score. Higher is safer to sign.

    Deductions are weighted by impact tier and state, and a single missing
    critical commercial element caps the score below the signable band.
    """
    missing = missing or []
    unclear = unclear or []
    risk_flags = risk_flags or []

    score = 100
    penalties = {"critical": 15, "high": 8, "medium": 4, "low": 2}

    # 1. Deduct for missing variables
    for item in missing:
        sev = str((item or {}).get("severity", "medium")).lower()
        score -= penalties.get(sev, 8)

    # 2. Deduct for unclear variables (half the penalty of missing)
    for item in unclear:
        sev = str((item or {}).get("severity", "medium")).lower()
        score -= max(1, penalties.get(sev, 8) // 2)

    # 3. Deduct for overarching risk flags
    score -= len(risk_flags) * 5

    # 4. BUSINESS LOGIC: The Risk Ceiling
    # If a critical commercial element is completely missing, the brief is inherently risky.
    # It cannot score in the "safe" zone, regardless of how well-written the rest of it is.
    has_critical_missing = any(
        str((item or {}).get("severity", "")).lower() == "critical" for item in missing
    )
    if has_critical_missing and score > 65:
        score = 65

    # Floor of 10, Ceiling of 100
    return max(10, min(100, int(score)))


def _answer_map(record: dict[str, Any]) -> dict[str, dict[str, str]]:
    state = record.get("brief_state") or {}
    raw = state.get("client_answers") or {}
    answers: dict[str, dict[str, str]] = {}
    for key, entry in raw.items():
        if isinstance(entry, dict):
            text = str(entry.get("answer") or "").strip()
            if text:
                answers[key] = {"answer": text, "answered_at": str(entry.get("answered_at") or "")}
    return answers


def client_answer_pairs(
    record: dict[str, Any],
    state: dict[str, Any] | None = None,
) -> list[dict[str, str]]:
    """Answered questions as (label, question, answer), for the brief-text merge."""
    state = state or (record.get("brief_state") or {})
    base = state.get("analysis") or {}
    raw = state.get("client_answers") or {}
    pairs: list[dict[str, str]] = []
    for kind in ("missing", "unclear"):
        for item in base.get(kind, []):
            entry = raw.get(str(item.get("id")))
            if not isinstance(entry, dict):
                continue
            answer = str(entry.get("answer") or "").strip()
            if not answer:
                continue
            pairs.append(
                {
                    "label": str(item.get("label") or "Scope detail"),
                    "question": str(item.get("question") or ""),
                    "answer": answer,
                }
            )
    return pairs


def build_analysis_view(record: dict[str, Any]) -> dict[str, Any] | None:
    """Apply the stored client answers to the base extraction, live."""
    state = record.get("brief_state") or {}
    base = state.get("analysis")
    if not base:
        return None

    answers = _answer_map(record)
    # A contradiction reopens a variable. The demotion map is persisted in
    # brief_state, so it survives a refresh without a new table or column.
    demoted = {
        str(key): value
        for key, value in (state.get("demoted") or {}).items()
        if isinstance(value, dict)
    }
    confirmed: list[dict[str, Any]] = []
    unclear: list[dict[str, Any]] = []
    missing: list[dict[str, Any]] = []
    newly_confirmed: list[str] = []

    for item in base.get("confirmed", []):
        key = str(item.get("id"))
        answer = answers.get(key)
        if key in demoted and not answer:
            reopened = deepcopy(item)
            reopened["detail"] = str(demoted[key].get("reason") or "")
            reopened["question"] = str(
                demoted[key].get("question")
                or f"Client indicated a change — confirm the final {item.get('label')}."
            )
            reopened["source"] = "contradiction"
            reopened["demoted_at"] = demoted[key].get("at")
            reopened["severity"] = "high"
            unclear.append(reopened)
            continue
        merged = deepcopy(item)
        if answer:
            # The client re-stated this fact: the concrete answer replaces the
            # extraction detail and is what the ledger must show first.
            merged["detail"] = answer["answer"]
            merged["resolved_value"] = answer["answer"]
            merged["answer"] = answer["answer"]
            merged["answered_at"] = answer.get("answered_at")
            merged["source"] = "client"
            newly_confirmed.append(key)
        confirmed.append(merged)

    for kind, target in (("unclear", unclear), ("missing", missing)):
        for item in base.get(kind, []):
            key = str(item.get("id"))
            answer = answers.get(key)
            if answer:
                merged = deepcopy(item)
                merged["detail"] = answer["answer"]
                merged["resolved_value"] = answer["answer"]
                merged["answer"] = answer["answer"]
                merged["answered_at"] = answer.get("answered_at")
                merged["source"] = "client"
                confirmed.append(merged)
                newly_confirmed.append(key)
            else:
                target.append(deepcopy(item))

    risk_flags = list(base.get("risk_flags") or [])
    # Scope concessions flagged during negotiation are permanent: the client
    # added scope or contradicted a locked constraint. They stay in the score
    # until the freelancer re-analyzes the brief.
    concessions = [
        deepcopy(item)
        for item in (state.get("concessions") or [])
        if isinstance(item, dict) and str(item.get("label") or "").strip()
    ]
    seen_flags = {str(flag).lower() for flag in risk_flags}
    for concession in concessions:
        label = str(concession.get("label") or "").strip()
        if label and label.lower() not in seen_flags:
            seen_flags.add(label.lower())
            risk_flags.append(label)
    question_count = len(base.get("unclear", [])) + len(base.get("missing", []))
    # The living brief: client-resolved facts, in the client's own words. Built
    # from the stored answers, so the notebook section needs zero LLM calls.
    clarifications = [
        {
            "id": str(item.get("id")),
            "label": str(item.get("label") or "Scope detail"),
            "value": str(item.get("resolved_value") or item.get("detail") or "").strip(),
            "question": str(item.get("question") or ""),
            "answered_at": item.get("answered_at"),
        }
        for item in confirmed
        if item.get("source") == "client"
        and str(item.get("resolved_value") or item.get("detail") or "").strip()
    ]
    reopened = [
        {
            "id": str(item.get("id")),
            "label": str(item.get("label") or "Scope detail"),
            "reason": str(item.get("detail") or ""),
            "question": str(item.get("question") or ""),
        }
        for item in unclear
        if item.get("source") == "contradiction"
    ]

    return {
        "summary": base.get("summary", ""),
        "confirmed": confirmed,
        "unclear": unclear,
        "missing": missing,
        "risk_flags": risk_flags,
        "verdict": base.get("verdict", ""),
        "engine": base.get("engine", "heuristic"),
        "model": base.get("model"),
        "model_used": base.get("model_used") or base.get("model"),
        "fallback": bool(base.get("fallback") or base.get("engine") == "gemini"),
        "latency_ms": base.get("latency_ms"),
        # The exact text this extraction came from, so the UI can tell a true
        # cache hit apart from a draft that has been edited since.
        "analyzed_text": state.get("analyzed_text"),
        "analyzed_at": base.get("analyzed_at"),
        "health_score": compute_health(missing, unclear, risk_flags),
        "question_count": question_count,
        "answered_count": sum(1 for key in answers if key not in demoted),
        "newly_confirmed": newly_confirmed,
        "concessions": concessions,
        "clarifications": clarifications,
        "reopened": reopened,
    }


def serialize_project(record: dict[str, Any]) -> dict[str, Any]:
    view = build_analysis_view(record)
    return {
        "id": str(record.get("id")),
        "title": record.get("title") or "Untitled brief",
        "client_name": record.get("client_name") or "Unnamed client",
        "status": record.get("status") or "drafting",
        "freelancer_email": record.get("freelancer_email"),
        "client_token": str(record.get("client_token")),
        "health_score": view["health_score"] if view else record.get("health_score"),
        "brief_text": record.get("brief_text") or "",
        "analysis": view,
        "question_count": view["question_count"] if view else 0,
        "answered_count": view["answered_count"] if view else 0,
        "client_submitted_at": record.get("client_submitted_at"),
        "created_at": str(record.get("created_at")),
        "updated_at": str(record.get("updated_at")),
    }


def questions_for_client(record: dict[str, Any]) -> list[dict[str, Any]]:
    """All base questions, including previously answered ones (for editing)."""
    state = record.get("brief_state") or {}
    base = state.get("analysis") or {}
    answers = _answer_map(record)
    questions: list[dict[str, Any]] = []

    for kind in ("missing", "unclear"):
        for item in base.get(kind, []):
            entry = answers.get(item.get("id"))
            questions.append(
                {
                    "id": str(item.get("id")),
                    "label": item.get("label") or "Scope detail",
                    "question": item.get("question") or "Please clarify this requirement.",
                    "why": item.get("why"),
                    "severity": item.get("severity") or "high",
                    "kind": kind,
                    "answer": entry["answer"] if entry else None,
                }
            )
    return questions


def apply_client_answers(
    record: dict[str, Any],
    answers: dict[str, str],
    respondent_email: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Merge answers into brief_state and return (new_state, analysis_view)."""
    state = deepcopy(record.get("brief_state") or {})
    base = state.get("analysis")
    if not base:
        raise ValueError("This brief has not been analysed yet.")

    valid_ids = {
        str(item.get("id"))
        for kind in ("missing", "unclear")
        for item in base.get(kind, [])
    }
    stamp = utc_iso()
    cleaned: dict[str, dict[str, str]] = {}
    for key, raw in answers.items():
        if key not in valid_ids:
            continue
        text = " ".join(str(raw).split()).strip()[:2000]
        if text:
            cleaned[key] = {"answer": text, "answered_at": stamp}

    if not cleaned:
        raise ValueError("None of the submitted answers match an open question.")

    merged_answers = dict(state.get("client_answers") or {})
    merged_answers.update(cleaned)
    state["client_answers"] = merged_answers
    state["client_submission"] = {
        "submitted_at": stamp,
        "respondent_email": respondent_email,
    }

    view = build_analysis_view({**record, "brief_state": state})
    if view is None:
        raise ValueError("The brief state could not be rebuilt.")
    return state, view
