"""Deterministic Statement of Work compiler.

Pure Python. No LLM call, no PDF library, no network. The same brief record and
the same confirmed answers must always produce the same Markdown, so the
Scope-Lock SHA-256 hash is a real fingerprint of the contract.
"""

from __future__ import annotations

import hashlib
from typing import Any

from .analysis import build_analysis_view, client_answer_pairs

_DATE_KEYS = ("deadline", "date", "timeline", "launch", "milestone", "delivery")
_MONEY_KEYS = ("budget", "price", "fee", "cost", "payment", "rate", "invoice")
_REVISION_KEYS = ("revision", "round", "acceptance", "sign-off", "approval")


def _clean(value: Any) -> str:
    return " ".join(str(value or "").split()).strip()


def _bullets(lines: list[str], empty: str) -> str:
    if not lines:
        return f"{empty}\n"
    return "\n".join(f"- {line}" for line in lines) + "\n"


def _matching(items: list[dict[str, Any]], keys: tuple[str, ...]) -> list[str]:
    found: list[str] = []
    for item in items:
        haystack = f"{_clean(item.get('label'))} {_clean(item.get('detail'))}".lower()
        if any(key in haystack for key in keys):
            label = _clean(item.get("label")) or "Scope item"
            detail = _clean(item.get("detail")) or _clean(item.get("answer"))
            found.append(f"**{label}** — {detail}" if detail else f"**{label}**")
    return found


def unresolved_risks(record: dict[str, Any]) -> list[dict[str, Any]]:
    """Every open variable, with its severity, in one flat list."""
    view = build_analysis_view(record) or {}
    risks: list[dict[str, Any]] = []
    for kind in ("missing", "unclear"):
        for item in view.get(kind, []):
            risks.append(
                {
                    "id": str(item.get("id") or ""),
                    "label": _clean(item.get("label")) or "Scope detail",
                    "question": _clean(item.get("question")),
                    "severity": str(item.get("severity") or "medium"),
                    "kind": kind,
                }
            )
    return risks


def blocking_variables(record: dict[str, Any]) -> list[dict[str, Any]]:
    """The exact list the accept endpoint gates on: unresolved `missing` items."""
    view = build_analysis_view(record) or {}
    blocking = [
        {
            "id": str(item.get("id") or ""),
            "label": _clean(item.get("label")) or "Scope detail",
            "question": _clean(item.get("question")),
            "severity": str(item.get("severity") or "medium"),
            "kind": "missing",
        }
        for item in view.get("missing", [])
    ]
    score = view.get("health_score")
    if isinstance(score, int) and score < 68:
        blocking.append(
            {
                "id": "score",
                "label": "Scope Health below 68",
                "question": "Resolve the open scope variables before signing.",
                "severity": "high",
                "kind": "score",
            }
        )
    return blocking


def _metadata(
    record: dict[str, Any],
    *,
    version: int,
    score: int | None,
    content_hash: str,
    forced: bool,
) -> str:
    created = _clean(record.get("created_at"))[:10] or "Undated"
    lines = [
        f"**Document:** Statement of Work (v{version})",
        f"**Project:** {_clean(record.get('title')) or 'Untitled brief'}",
        f"**Client:** {_clean(record.get('client_name')) or 'Unnamed client'}",
        f"**Date:** {created}",
        f"**Scope Health Score:** {score if score is not None else 'not scored'}/100",
        f"**Scope-Lock SHA-256:** `{content_hash}`",
        f"**Risk override applied:** {'yes' if forced else 'no'}",
    ]
    return "\n".join(lines) + "\n"


def compile_sow(
    record: dict[str, Any],
    *,
    version: int,
    forced: bool = False,
) -> dict[str, Any]:
    """Compile the snapshot. Returns markdown, hash and the unresolved list."""
    view = build_analysis_view(record) or {}
    confirmed = list(view.get("confirmed") or [])
    score = view.get("health_score")
    risks = unresolved_risks(record)
    answers = client_answer_pairs(record)
    state = record.get("brief_state") or {}

    title = _clean(record.get("title")) or "Untitled brief"
    client = _clean(record.get("client_name")) or "Unnamed client"
    summary = _clean(view.get("summary")) or "No structured summary has been produced."

    deliverables = [
        f"**{_clean(item.get('label')) or 'Scope item'}** — {_clean(item.get('detail'))}"
        for item in confirmed
        if _clean(item.get("detail"))
    ]
    timeline = _matching(confirmed, _DATE_KEYS)
    money = _matching(confirmed, _MONEY_KEYS)
    revisions = _matching(confirmed, _REVISION_KEYS)

    sections: list[str] = [
        f"# Statement of Work — {title}\n",
        "## 1. Project Overview\n",
        f"{summary}\n",
        f"The work is commissioned by **{client}** under the scope recorded in the project "
        f"brief. This document is a snapshot of the confirmed commercial terms, not a "
        f"summary of the original request.\n",
        "### Confirmed project facts\n",
        _bullets(
            [f"**{_clean(item.get('label'))}** — {_clean(item.get('detail'))}" for item in confirmed],
            "_No confirmed facts are recorded yet._",
        ),
        "## 2. Confirmed Deliverables & Scope Boundaries\n",
        _bullets(deliverables, "_No deliverable has been confirmed in writing yet._"),
        "### Explicitly out of scope\n",
        _bullets(
            [f"**{risk['label']}** — any work needed to close this open variable." for risk in risks],
            "_Nothing is listed as excluded; assume the scope boundaries above only._",
        ),
        "## 3. Timeline & Milestones\n",
        _bullets(timeline, "_No dated milestone has been confirmed._"),
        "## 4. Budget & Payment Terms\n",
        _bullets(money, "_No budget figure or payment schedule has been confirmed._"),
        "## 5. Revision & Acceptance Criteria\n",
        _bullets(revisions, "_No revision cap or acceptance test has been confirmed._"),
        "## 6. Client-Confirmed Q&A Log\n",
    ]

    if answers:
        for index, pair in enumerate(answers, start=1):
            label = _clean(pair.get("label")) or "Scope detail"
            question = _clean(pair.get("question"))
            answer = _clean(pair.get("answer"))
            heading = f"**{index}. {label}**"
            if question:
                heading += f" — _asked: {question}_"
            sections.append(f"{heading}\n\n> {answer}\n")
    else:
        sections.append("_No client Q&A answer has been confirmed yet._\n")

    if forced and risks:
        sections.append("## 7. Assumed Risks & Explicit Exclusions (Unpriced Variables)\n")
        sections.append(
            "The freelancer accepted this scope with the following variables still open. "
            "They are **excluded from the fixed price** and are not committed deliverables. "
            "Any work needed to close them is a separate, chargeable change order.\n"
        )
        for risk in risks:
            sections.append(
                f"- **{risk['label']}** ({risk['severity']}) — excluded from this contract. "
                f"Open question: {risk['question'] or 'to be confirmed.'}"
            )
        sections.append("")
    elif risks:
        sections.append("## 7. Open Items\n")
        sections.append(
            "These variables were still open when this snapshot was generated. "
            "They must be closed before the scope is signed.\n"
        )
        for risk in risks:
            sections.append(
                f"- **{risk['label']}** ({risk['severity']}) — {risk['question'] or 'to be confirmed.'}"
            )
        sections.append("")

    forced_note = _clean(state.get("forced_at"))
    if forced and forced_note:
        sections.append(f"_Override recorded at {forced_note}._\n")

    body = "\n".join(sections).strip() + "\n"
    content_hash = hashlib.sha256(body.encode("utf-8")).hexdigest()
    markdown = (
        f"<!-- Scope-Lock SHA-256: {content_hash} -->\n\n"
        + _metadata(record, version=version, score=score, content_hash=content_hash, forced=forced)
        + "\n---\n\n"
        + body
    )

    return {
        "markdown": markdown,
        "content_hash": content_hash,
        "scope_health_score": score,
        "unresolved_risks": risks,
        "blocking_variables": blocking_variables(record),
    }
