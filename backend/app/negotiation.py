"""Multi-turn client negotiation: anchored delta review + deterministic preview.

Two speeds:

* ``simulate`` is 100% deterministic and read-only. It powers the live typing
  preview and never touches PostgreSQL or an LLM.
* ``anchored_delta_review`` runs the existing three-tier failover router and is
  allowed to look ONLY at the open items that were asked plus the client's new
  reply. It may never mine the original brief for new questions.

The freelancer decides when the loop ends. Nothing here auto-sends a follow-up.
"""

from __future__ import annotations

import json
import logging
import re
from copy import deepcopy
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from .ai import complete_json
from .analysis import build_analysis_view, utc_iso

logger = logging.getLogger(__name__)

# ── 16 deterministic risk rules (mirrors the browser lexicon) ────────────────
# `flag` is the sentence stored in the analysis. `punctuates` is False for rules
# that fire on a client answering the question we asked (a stated price is the
# resolution, not a new risk).
RISK_RULES: list[dict[str, Any]] = [
    {
        "id": "fixed-price",
        "flag": "A single figure is anchored without a deliverable list",
        "severity": "medium",
        "punctuates": False,
        "pattern": r"(?:[$€£₹]\s?\d[\d,]*(?:\.\d+)?)",
    },
    {
        "id": "urgency",
        "flag": "Compressed timeline with no fixed date",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\b(asap|as soon as possible|urgent(?:ly)?|immediately|right away|by (?:eod|cob|tonight|tomorrow)|end of (?:the )?(?:day|week)|this week)\b",
    },
    {
        "id": "underestimation",
        "flag": "Effort minimisation language",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\b(simple|quick|easy|effortless|straightforward|tiny|just a (?:few|quick|small|simple))\b",
    },
    {
        "id": "clone",
        "flag": "Borrowed reference without a requirements breakdown",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\b(clone|replica|knock-?off)\b|\b(?:exact|identical)\s+(?:copy|clone)\b",
    },
    {
        "id": "flexible-budget",
        "flag": "Budget is not anchored to a number",
        "severity": "critical",
        "punctuates": True,
        "pattern": r"\bflexible budget\b|\bbudget (?:is )?flexible\b|\bopen (?:on|to) (?:the )?budget\b|\bwe can (?:figure|work) (?:out|around) (?:the )?budget\b",
    },
    {
        "id": "revisions",
        "flag": "Unbounded revision clause",
        "severity": "critical",
        "punctuates": True,
        "pattern": r"\bunlimited revisions?\b|\b(?:as many|endless|infinite) revisions?\b|\buntil (?:we'?re|you'?re|i'?m) (?:happy|satisfied)\b",
    },
    {
        "id": "subjective",
        "flag": "Subjective acceptance criteria",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\bwe'?ll know it when we see it\b|\bmake it pop\b|\bwow factor\b|\bworld[- ]class\b",
    },
    {
        "id": "deferred-payment",
        "flag": "Exposure or deferred payment instead of cash",
        "severity": "critical",
        "punctuates": True,
        "pattern": r"\b(exposure|equity|revenue share|royalt(?:y|ies))\b|\bfuture (?:work|projects?)\b|\bmore projects? (?:later|after)\b",
    },
    {
        "id": "scope-creep",
        "flag": "Open-ended add-ons inside the current phase",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\b(?:a few|some) (?:more|extra|small) (?:things|features|tweaks|changes|additions)\b|\bwhile you'?re at it\b|\bcan you also\b|\bjust add\b|\bintegrate with everything\b|\ball platforms\b|\bevery device\b",
    },
    {
        "id": "undecided",
        "flag": "A requirement is still undecided",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\b(?:tbd|tbc|to be (?:decided|confirmed|determined)|not sure yet|figure (?:it|that) out later|decide later)\b",
    },
    {
        "id": "budget-pressure",
        "flag": "Budget is described only as small",
        "severity": "medium",
        "punctuates": True,
        "pattern": r"\b(?:small|tight|limited) budget\b|\bnot much budget\b|\bcheap(?:er|est)?\b|\bdiscount\b",
    },
    {
        "id": "no-spec",
        "flag": "No specification; discovery is unpaid",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\b(?:no spec|no brief|nothing formal|rough idea|in my head|just an idea)\b",
    },
    {
        "id": "borrowed-reference",
        "flag": "Borrowed reference with no breakdown",
        "severity": "medium",
        "punctuates": True,
        "pattern": r"\b(?:like|similar to|inspired by|same as|just like)\s+[A-Z][A-Za-z0-9.&'-]{2,}",
    },
    {
        "id": "tweaks",
        "flag": "Minimised change request",
        "severity": "medium",
        "punctuates": True,
        "pattern": r"\ba few tweaks?\b|\bminor (?:changes|tweaks|edits)\b|\bquick (?:fix|turnaround|change)\b",
    },
    {
        "id": "ownership-gap",
        "flag": "Recurring ownership is unassigned",
        "severity": "high",
        "punctuates": True,
        "pattern": r"\b(?:you (?:own|handle|take care of) (?:it|everything)|we'?ll figure out (?:the )?(?:hosting|domain|ownership|legal))\b",
    },
    {
        "id": "skip-qa",
        "flag": "Quality work removed from scope",
        "severity": "medium",
        "punctuates": True,
        "pattern": r"\b(?:no need for|skip) (?:testing|qa|security|docs|documentation)\b",
    },
]

_COMPILED = [
    {**rule, "regex": re.compile(rule["pattern"], re.IGNORECASE)} for rule in RISK_RULES
]

_FIELD_RULES: list[tuple[str, tuple[str, ...], re.Pattern[str]]] = [
    (
        "budget",
        ("budget", "price", "fee", "cost", "rate", "amount", "quote"),
        re.compile(
            r"(?:[$€£₹]\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:k|usd|eur|gbp|inr)\b|\bno budget\b|\bfixed (?:price|fee)\b)",
            re.IGNORECASE,
        ),
    ),
    (
        "timeline",
        ("deadline", "date", "timeline", "launch", "delivery", "milestone", "schedule"),
        re.compile(
            r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d+\s*(?:day|week|month)s?|q[1-4]|no deadline|fixed date)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "revisions",
        ("revision", "round", "iteration", "change request"),
        re.compile(
            r"\b(?:\d+\s*(?:round|revision|iteration)s?|no revisions?|final only|two rounds|one round|three rounds)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "acceptance",
        ("acceptance", "sign-off", "sign off", "definition of done", "approve", "approval"),
        re.compile(
            r"\b(accept(?:ance|ed)?|sign[- ]?off|definition of done|checklist|approv(?:e|al))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "payment",
        ("payment", "deposit", "invoice", "milestone", "schedule", "upfront", "advance"),
        re.compile(
            r"\b(deposit|upfront|up front|advance|milestone|invoice|on delivery|\d+\s?%)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "ownership",
        ("ownership", "hosting", "domain", "maintenance", "handover", "hand over", "ip "),
        re.compile(
            r"\b(own|owns|ownership|hosting|domain|maintenance|hand[- ]?over|we will handle|you will handle)\b",
            re.IGNORECASE,
        ),
    ),
]

_NEGATIVE = re.compile(
    r"\b(not sure|no idea|don'?t know|do not know|tbd|tbc|to be (?:decided|confirmed)|"
    r"still deciding|figure (?:it|that) out later|decide later|later)\b",
    re.IGNORECASE,
)

_NEW_SCOPE = re.compile(
    r"\b(also|plus|additionally|one more thing|while you'?re at it|can you add|"
    r"could you add|we'?d also like|and another|extend(?:ing)? the scope)\b",
    re.IGNORECASE,
)

_CONTRADICTION = re.compile(
    r"\b(unlimited revisions?|until we'?re happy|small(?:er)? budget|tight budget|"
    r"less than|reduced budget|move the deadline|sooner|bring it forward|"
    r"no extra cost|for free|same price|at no additional cost|"
    # A confirmed variable being walked back: "we may not need the iOS app".
    r"(?:may|might|probably) not (?:need|want)|no longer (?:need|want|require))\b",
    re.IGNORECASE,
)

_MAX_REPLY = 4000


class DeltaVariableUpdate(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    status: Literal["resolved", "still_unclear"]
    commitment: str | None = Field(default=None, max_length=400)
    reason: str | None = Field(default=None, max_length=400)


class DeltaConcession(BaseModel):
    label: str = Field(min_length=2, max_length=120)
    detail: str = Field(default="", max_length=400)
    severity: Literal["critical", "high", "medium", "low"] = "medium"
    kind: Literal["new_scope", "contradiction"] = "new_scope"
    # The locked variable this reply contradicts. When the model omits it, the
    # rules engine matches the concession text against the confirmed labels.
    contradicts_variable_id: str | None = Field(default=None, max_length=64)


class DeltaReview(BaseModel):
    variable_updates: list[DeltaVariableUpdate] = Field(default_factory=list)
    # Deliberately uncapped: the client can add as much new scope as they like,
    # and every item must be recorded.
    scope_concessions: list[DeltaConcession] = Field(default_factory=list)


DELTA_SYSTEM_PROMPT = """You are BriefReady's scope-delta reviewer. You review ONE new client reply against the exact questions that were asked.

You receive:
- ORIGINAL BRIEF: read-only context. Never mine it for new findings, new questions or new risks.
- LOCKED ITEMS: already confirmed. They stay locked.
- OPEN ITEMS: the only items you may evaluate, each with an id.
- CLIENT REPLY: the client's new free-form message.

Return ONE JSON object, no markdown:
{
  "variable_updates": [{"id": "<open item id>", "status": "resolved|still_unclear", "commitment": "the clean commitment in the client's own terms", "reason": "why it is still unclear"}],
  "scope_concessions": [{"label": "short noun phrase", "detail": "what changed", "severity": "critical|high|medium|low", "kind": "new_scope|contradiction", "contradicts_variable_id": "<locked item id, or null>"}]
}

RULES
1. Evaluate ONLY the ids in OPEN ITEMS. Never invent an id. Never add a question that was not asked.
2. resolved only when the reply commits to something concrete the freelancer can price or plan. A vague promise is still_unclear.
3. scope_concessions is uncapped in count, but each item must meet ONE of these two conditions:
   a) the CLIENT REPLY explicitly adds a deliverable or feature that was not in scope before (kind: new_scope);
   b) the CLIENT REPLY explicitly contradicts a locked constraint: a smaller budget, a tighter deadline, unlimited revisions, free extra work (kind: contradiction).
   For kind=contradiction, always set contradicts_variable_id to the id of the LOCKED item it contradicts. Use null only when no locked item matches.
4. Do NOT list the original brief's own gaps as concessions. Do NOT repeat the open items as concessions.
5. If the reply is small talk or asks a question, return no updates and no concessions.
6. Severity: critical only for total price, final deadline or IP/rights. Operational detail is medium.
"""


def _clean(value: Any) -> str:
    return " ".join(str(value or "").split()).strip()


def _sentence_around(text: str, match: re.Match[str]) -> str:
    start = max(
        text.rfind(".", 0, match.start()),
        text.rfind("\n", 0, match.start()),
        text.rfind("!", 0, match.start()),
        text.rfind("?", 0, match.start()),
    )
    end_candidates = [
        index
        for index in (
            text.find(".", match.end()),
            text.find("\n", match.end()),
            text.find("!", match.end()),
            text.find("?", match.end()),
        )
        if index != -1
    ]
    end = min(end_candidates) + 1 if end_candidates else len(text)
    sentence = _clean(text[start + 1 : end])
    return sentence[:300] if sentence else _clean(match.group(0))[:300]


def open_items(record: dict[str, Any]) -> list[dict[str, Any]]:
    """The unresolved questions, in the order the client should see them."""
    view = build_analysis_view(record) or {}
    items: list[dict[str, Any]] = []
    for kind in ("missing", "unclear"):
        for item in view.get(kind, []):
            items.append(
                {
                    "id": str(item.get("id") or ""),
                    "label": _clean(item.get("label")) or "Scope detail",
                    "question": _clean(item.get("question")),
                    "why": _clean(item.get("why")),
                    "severity": str(item.get("severity") or "medium"),
                    "kind": kind,
                }
            )
    return [item for item in items if item["id"]]


def locked_items(record: dict[str, Any]) -> list[dict[str, Any]]:
    view = build_analysis_view(record) or {}
    return [
        {
            "id": str(item.get("id") or ""),
            "label": _clean(item.get("label")) or "Scope item",
            "detail": _clean(item.get("detail") or item.get("answer")),
        }
        for item in view.get("confirmed", [])
    ]


# Specific fields win over generic ones: "Post-launch ownership" must not be read
# as a timeline question just because it contains the word "launch".
_FIELD_ORDER = ("budget", "payment", "revisions", "acceptance", "ownership", "timeline")


def _field_for(item: dict[str, Any]) -> str:
    """Classify by the label first, then by the question.

    The label is the freelancer's own noun phrase ("Acceptance criteria"), so it
    is more reliable than the question, which often mentions payment or dates in
    passing. Falling back to the question only when the label is generic keeps
    "Acceptance criteria" from being read as a payment item.
    """
    label = str(item.get("label") or "").lower()
    question = str(item.get("question") or "").lower()
    for source in (label, f"{label} {question}"):
        for name in _FIELD_ORDER:
            keys = next(rule[1] for rule in _FIELD_RULES if rule[0] == name)
            for key in keys:
                if re.search(rf"(?<![a-z]){re.escape(key)}(?![a-z])", source):
                    return name
    return "other"


def deterministic_updates(
    items: list[dict[str, Any]], reply: str
) -> list[dict[str, Any]]:
    """Field-completion math. Same code path as the preview, so they agree."""
    text = _clean(reply)
    if not text:
        return []
    negative = bool(_NEGATIVE.search(text))
    updates: list[dict[str, Any]] = []
    # A free-form sentence can only stand in for ONE unclassified item; crediting
    # several at once would fake a health jump the client never committed to.
    other_used = False

    for item in items:
        field = _field_for(item)
        if field == "other":
            if not negative and len(text) >= 30 and not other_used:
                other_used = True
                updates.append(
                    {
                        "id": item["id"],
                        "status": "resolved",
                        "commitment": text[:240],
                        "label": item.get("label"),
                    }
                )
            continue

        pattern = next(rule[2] for rule in _FIELD_RULES if rule[0] == field)
        match = pattern.search(text)
        if negative or not match:
            continue
        updates.append(
            {
                "id": item["id"],
                "status": "resolved",
                "commitment": _sentence_around(text, match),
                "label": item.get("label"),
            }
        )
    return updates


def scan_risks(reply: str) -> list[dict[str, Any]]:
    """Hits from the 16 deterministic rules, in a stable order."""
    hits: list[dict[str, Any]] = []
    for rule in _COMPILED:
        if rule["regex"].search(reply or ""):
            hits.append({"id": rule["id"], "label": rule["flag"], "severity": rule["severity"]})
    return hits


def _new_scope_concessions(reply: str) -> list[dict[str, Any]]:
    """Deterministic fallback: only explicit new scope or explicit contradiction."""
    text = _clean(reply)
    concessions: list[dict[str, Any]] = []
    if _CONTRADICTION.search(text):
        match = _CONTRADICTION.search(text)
        concessions.append(
            {
                "label": "Client contradicted a locked constraint",
                "detail": _sentence_around(text, match),
                "severity": "high",
                "kind": "contradiction",
            }
        )
    if _NEW_SCOPE.search(text):
        match = _NEW_SCOPE.search(text)
        concessions.append(
            {
                "label": "Client added new scope in this reply",
                "detail": _sentence_around(text, match),
                "severity": "medium",
                "kind": "new_scope",
            }
        )
    return concessions


# Words that carry no matching signal when a concession must be tied to the
# confirmed variable it contradicts.
_MATCH_STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "may", "not", "need",
    "want", "said", "says", "indicated", "removed", "remove", "change", "changed",
    "new", "more", "less", "now", "will", "have", "get", "also", "add", "added",
    "our", "you", "your", "we", "us", "its", "was", "were", "are", "but", "can",
    "client", "brief", "scope", "project", "maybe", "perhaps", "only", "final",
}


def _match_tokens(*values: Any) -> set[str]:
    words: set[str] = set()
    for value in values:
        for word in re.findall(r"[a-z0-9]+", str(value or "").lower()):
            if len(word) >= 3 and word not in _MATCH_STOPWORDS:
                words.add(word)
    return words


def _match_confirmed(
    record: dict[str, Any],
    concession: dict[str, Any],
    blocked: set[str],
) -> dict[str, Any] | None:
    """The confirmed variable a contradiction reopens, or None.

    An explicit ``contradicts_variable_id`` wins. Otherwise the concession text
    is scored against each confirmed label and detail; longer shared words score
    higher, so "ios" beats a generic "app".
    """
    view = build_analysis_view(record) or {}
    confirmed = [
        item for item in view.get("confirmed") or [] if str(item.get("id")) not in blocked
    ]
    by_id = {str(item.get("id")): item for item in confirmed}
    explicit = _clean(concession.get("contradicts_variable_id"))
    if explicit and explicit in by_id:
        return by_id[explicit]

    haystack = _match_tokens(concession.get("label"), concession.get("detail"))
    best: dict[str, Any] | None = None
    best_score = 0
    for item in confirmed:
        shared = haystack & _match_tokens(
            item.get("label"), item.get("detail"), item.get("resolved_value")
        )
        score = sum(len(word) for word in shared)
        if score > best_score:
            best, best_score = item, score
    # A shared three-letter word is not enough on its own.
    return best if best_score >= 3 else None


def _clarification(target: dict[str, Any], concession: dict[str, Any]) -> str:
    detail = _clean(concession.get("detail")) or _clean(concession.get("label"))
    label = _clean(target.get("label")) or "scope detail"
    if detail:
        return f'Client indicated "{detail}" — confirm the final {label}.'[:240]
    return f"Confirm the final {label}."[:240]


def _state_with(
    record: dict[str, Any],
    resolved: list[dict[str, Any]],
    concessions: list[dict[str, Any]],
    stamp: str | None = None,
) -> dict[str, Any]:
    """Deep-copied brief_state with the simulated answers applied. Never mutates."""
    state = deepcopy(record.get("brief_state") or {})
    answers = dict(state.get("client_answers") or {})
    for update in resolved:
        answers[str(update["id"])] = {
            "answer": _clean(update.get("commitment")) or "Confirmed by the client.",
            "answered_at": stamp or utc_iso(),
        }
    state["client_answers"] = answers

    existing = list(state.get("concessions") or [])
    seen = {_clean(item.get("label")).lower() for item in existing if isinstance(item, dict)}
    added: list[dict[str, Any]] = []
    for concession in concessions:
        label = _clean(concession.get("label"))
        if not label or label.lower() in seen:
            continue
        seen.add(label.lower())
        added.append(concession)
        existing.append(
            {
                "label": label,
                "detail": _clean(concession.get("detail")),
                "severity": str(concession.get("severity") or "medium"),
                "kind": str(concession.get("kind") or "new_scope"),
                "flagged_at": stamp or utc_iso(),
            }
        )
    state["concessions"] = existing

    # Demotion: a contradiction moves the confirmed variable it hits back into
    # Unclear, with a question that reopens it for the next round.
    demoted = dict(state.get("demoted") or {})
    for update in resolved:
        demoted.pop(str(update["id"]), None)
    blocked = set(demoted) | {str(update["id"]) for update in resolved}
    for concession in added:
        if str(concession.get("kind") or "") != "contradiction":
            continue
        target = _match_confirmed(record, concession, blocked)
        if not target:
            continue
        target_id = str(target.get("id"))
        blocked.add(target_id)
        demoted[target_id] = {
            "id": target_id,
            "label": _clean(target.get("label")) or "Scope detail",
            "reason": _clean(concession.get("detail")) or _clean(concession.get("label")),
            "question": _clarification(target, concession),
            "at": stamp or utc_iso(),
        }
    if demoted:
        state["demoted"] = demoted
    return state


def _with_pinned(
    resolved: list[dict[str, Any]],
    pinned: dict[str, str] | None,
    items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Structured Form answers always win: the client typed them verbatim."""
    if not pinned:
        return resolved
    labels = {item["id"]: item["label"] for item in items}
    merged = {str(update["id"]): dict(update) for update in resolved}
    order = [str(update["id"]) for update in resolved]
    for key, value in pinned.items():
        key = str(key)
        text = _clean(value)
        if key not in labels or not text:
            continue
        if key in merged:
            merged[key]["commitment"] = text[:240]
            continue
        merged[key] = {
            "id": key,
            "status": "resolved",
            "commitment": text[:240],
            "label": labels[key],
        }
        order.append(key)
    return [merged[key] for key in order]


def simulate(
    record: dict[str, Any],
    reply: str,
    pinned: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Read-only deterministic preview. No LLM, no database write."""
    current = build_analysis_view(record) or {}
    current_score = int(current.get("health_score") or 0)
    items = open_items(record)
    # Structured Form: only the questions the client actually filled resolve.
    # The composed text still feeds the concession scan, never a guess.
    base = [] if pinned else deterministic_updates(items, reply)
    resolved = _with_pinned(base, pinned, items)

    existing_flags = {str(flag).lower() for flag in current.get("risk_flags") or []}
    new_flags = [
        hit
        for hit in scan_risks(reply)
        if next(rule for rule in _COMPILED if rule["id"] == hit["id"])["punctuates"]
        and hit["label"].lower() not in existing_flags
    ]
    concessions = _new_scope_concessions(reply)
    concessions.extend(
        {"label": hit["label"], "detail": "", "severity": hit["severity"], "kind": "new_scope"}
        for hit in new_flags
    )

    simulated = {**record, "brief_state": _state_with(record, resolved, concessions)}
    projected_view = build_analysis_view(simulated) or {}
    projected = int(projected_view.get("health_score") or current_score)

    return {
        "current_score": current_score,
        "projected_score": projected,
        "score_delta": projected - current_score,
        "resolved_preview": [
            {
                "id": update["id"],
                "label": update.get("label") or "Scope detail",
                "commitment": update.get("commitment") or "",
            }
            for update in resolved
        ],
        "still_open": [
            item for item in items if item["id"] not in {u["id"] for u in resolved}
        ],
        "new_risk_flags": new_flags,
        "engine": "deterministic",
    }


def _llm_messages(record: dict[str, Any], reply: str) -> tuple[str, str]:
    items = open_items(record)
    locked = locked_items(record)
    brief = _clean(record.get("brief_text"))[:6000]
    open_block = "\n".join(
        f"- id={item['id']} | severity={item['severity']} | label={item['label']} | asked={item['question']}"
        for item in items
    ) or "- (none)"
    locked_block = (
        "\n".join(
            f"- id={item['id']} | {item['label']}: {item['detail']}" for item in locked
        )
        or "- (none)"
    )
    user = (
        f'ORIGINAL BRIEF (read-only context):\n"""\n{brief}\n"""\n\n'
        f"LOCKED ITEMS:\n{locked_block}\n\n"
        f"OPEN ITEMS (the only ids you may evaluate):\n{open_block}\n\n"
        f"CLIENT REPLY (verbatim):\n\"\"\"\n{_clean(reply)[:_MAX_REPLY]}\n\"\"\"\n\n"
        "Return the JSON object only."
    )
    return DELTA_SYSTEM_PROMPT, user


async def anchored_delta_review(
    record: dict[str, Any],
    reply: str,
    pinned: dict[str, str] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str]:
    """Return (resolved updates, concessions, engine). Falls back cleanly."""
    items = open_items(record)
    allowed = {item["id"] for item in items}
    # A structured turn is anchored to the ids the client typed into. This is
    # what keeps the live preview and the saved turn on the same numbers.
    structured = bool(pinned)

    try:
        raw, model = await complete_json(*_llm_messages(record, reply), max_tokens=1200)
    except Exception as exc:  # noqa: BLE001 - the deterministic path is always available
        logger.warning("Anchored delta review failed: %s", exc)
        raw, model = None, None

    if raw:
        try:
            payload = _extract_json(raw)
            review = DeltaReview.model_validate(payload)
        except (ValueError, ValidationError, json.JSONDecodeError) as exc:
            logger.warning("Delta review failed validation, using the rules engine: %s", exc)
        else:
            resolved: list[dict[str, Any]] = []
            for update in review.variable_updates:
                if update.id not in allowed or update.status != "resolved":
                    continue
                if structured and update.id not in pinned:
                    continue
                resolved.append(
                    {
                        "id": update.id,
                        "status": "resolved",
                        "commitment": _clean(update.commitment)
                        or "Confirmed by the client.",
                        "label": next(
                            (item["label"] for item in items if item["id"] == update.id),
                            "Scope detail",
                        ),
                    }
                )
            concessions = [
                {
                    "label": _clean(item.label),
                    "detail": _clean(item.detail),
                    "severity": item.severity,
                    "kind": item.kind,
                    "contradicts_variable_id": _clean(item.contradicts_variable_id),
                }
                for item in review.scope_concessions
                if _clean(item.label)
            ]
            return (
                _with_pinned(resolved, pinned, items),
                concessions,
                f"llm:{model}" if model else "llm",
            )

    resolved = (
        _with_pinned([], pinned, items)
        if structured
        else deterministic_updates(items, reply)
    )
    return resolved, _new_scope_concessions(reply), "rules:briefready-rules-v1"


def _extract_json(content: str) -> dict[str, Any]:
    text = (content or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end <= start:
        raise ValueError("No JSON object in the model response.")
    return json.loads(text[start : end + 1])


def apply_delta(
    record: dict[str, Any],
    resolved: list[dict[str, Any]],
    concessions: list[dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Return the new brief_state and the recomputed view for persistence."""
    stamp = utc_iso()
    state = _state_with(record, resolved, concessions, stamp=stamp)
    state["negotiation"] = {
        **(state.get("negotiation") or {}),
        "last_client_reply_at": stamp,
    }
    state["pending_round"] = None
    view = build_analysis_view({**record, "brief_state": state})
    if view is None:
        raise ValueError("The brief state could not be rebuilt.")
    return state, view


def score_after(record: dict[str, Any], state: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    view = build_analysis_view({**record, "brief_state": state}) or {}
    return int(view.get("health_score") or 0), view

