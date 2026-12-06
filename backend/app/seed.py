from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from .analysis import compute_health
from .config import settings

logger = logging.getLogger(__name__)

_SEED_LOCK = asyncio.Lock()
_SEEDED_SESSIONS: set[str] = set()


def _confirmed(index: int, label: str, detail: str) -> dict[str, Any]:
    return {
        "id": f"c-{index}",
        "label": label,
        "detail": detail,
        "question": None,
        "why": None,
        "severity": "low",
        "source": None,
        "answer": None,
        "answered_at": None,
    }


def _question(
    prefix: str,
    index: int,
    label: str,
    question: str,
    why: str,
    severity: str,
) -> dict[str, Any]:
    return {
        "id": f"{prefix}-{index}",
        "label": label,
        "detail": None,
        "question": question,
        "why": why,
        "severity": severity,
        "source": None,
        "answer": None,
        "answered_at": None,
    }


def _analysis(
    confirmed: list[dict[str, Any]],
    unclear: list[dict[str, Any]],
    missing: list[dict[str, Any]],
    risk_flags: list[str],
    summary: str,
    verdict: str,
) -> dict[str, Any]:
    return {
        "summary": summary,
        "confirmed": confirmed,
        "unclear": unclear,
        "missing": missing,
        "risk_flags": risk_flags,
        "verdict": verdict,
        "engine": "groq",
        "model": "openai/gpt-oss-20b",
        "model_used": "openai/gpt-oss-20b",
        "fallback": False,
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
        "health_score": compute_health(missing, unclear, risk_flags),
        "question_count": len(unclear) + len(missing),
        "answered_count": 0,
    }


WOOFLY_BRIEF = """Hey! We're launching Woofly and need a simple clone of Rover for dog walkers. It should be quick — basically just a booking flow with owner and walker profiles, Stripe payments and in-app chat.

Budget is flexible, but we're thinking exposure and a small fee for now, with more projects later if it goes well. Can you get the MVP live by end of week? We'll know it when we see it.

A few tweaks after launch are fine, and we'd like unlimited revisions until we're happy. Also, please integrate with everything — maps, push notifications, the works — and share a full timeline ASAP."""

ATLAS_BRIEF = """Hi — we need a fitness app built. iOS first, Android later. Six weeks should be enough for the MVP. Budget is approved at $18,000, which feels fair for something lean.

Core features: onboarding, workout plans, Apple Health sync, progress photos, push reminders and a simple social feed. We have designs for most screens but not all. Analytics can be figured out later.

We don't need QA or docs for the MVP — we'll test it ourselves. Need it in the App Store by Feb 14. Who owns the App Store account? We'll figure that out at handover."""

LUMEN_BRIEF = """Scope: brand strategy, visual identity, and a 24-page design system. Final deliverables include the logo suite, type scale, colour tokens, a Figma component library, and a brand guideline PDF. Editable Figma source files are included.

Timeline: 8 weeks from kickoff, with two structured review rounds — one at direction, one at system. Budget approved at $12,000: 50% upfront and 50% on handover. Fonts are licensed under our existing Adobe account. We may also want social templates later, but that's not urgent."""


WOOFLY_ANALYSIS = _analysis(
    confirmed=[
        _confirmed(1, "Two-sided marketplace", "Booking, owner profiles and walker profiles are explicitly requested."),
        _confirmed(2, "Stripe payments", "Stripe is named as the payment rail."),
        _confirmed(3, "In-app chat", "Owner-to-walker chat is listed as an MVP feature."),
    ],
    unclear=[
        _question(
            "u",
            1,
            "Revision ceiling",
            "How many revision rounds are included, and what starts a new change request?",
            "The brief asks for unlimited revisions until the client is happy. That is an infinite liability.",
            "critical",
        ),
        _question(
            "u",
            2,
            "Launch market",
            "Which city or market is v1 launching in, and how many walkers must be onboarded?",
            "Marketplace scope depends on supply density, support and matching logic — not just screens.",
            "high",
        ),
    ],
    missing=[
        _question(
            "m",
            1,
            "Budget ceiling",
            "What is the approved budget range for this phase, and what does it include?",
            "Exposure and a small fee are offered instead of a number. The risk cannot be priced.",
            "critical",
        ),
        _question(
            "m",
            2,
            "Hard launch date",
            "What exact date must the MVP be live, and what happens if app-store review slips?",
            "End of week leaves no room for QA, store review or payment verification.",
            "critical",
        ),
        _question(
            "m",
            3,
            "Acceptance criteria",
            "What must be true for you to accept the MVP and release payment?",
            "We'll know it when we see it cannot be tested, estimated or signed off.",
            "high",
        ),
    ],
    risk_flags=[
        "Unbounded revisions until the client is happy",
        "Exposure-based compensation instead of a cash fee",
        "Payments, chat and app-store launch promised in under a week",
    ],
    summary=(
        "A two-sided dog-walking marketplace with payments and chat, offered against exposure "
        "and an end-of-week launch. The product surface is broad; the commercial terms are empty."
    ),
    verdict=(
        "Not signable. Budget, launch date and acceptance criteria are undefined, the revision "
        "clause is unbounded, and the offer is exposure rather than a fee."
    ),
)

ATLAS_ANALYSIS = _analysis(
    confirmed=[
        _confirmed(1, "iOS-first product", "The first release is explicitly iOS-first, with Android deferred."),
        _confirmed(2, "Six-week build window", "A six-week MVP delivery window is stated."),
        _confirmed(3, "Approved budget", "The brief states an approved budget of $18,000."),
    ],
    unclear=[
        _question(
            "u",
            1,
            "App Store ownership",
            "Whose Apple Developer account will publish the app, and who owns it after handover?",
            "Account ownership controls release access, renewals and every future update.",
            "high",
        ),
        _question(
            "u",
            2,
            "Post-launch content",
            "Who updates workout plans and content after launch?",
            "Content operations are recurring work that is not scoped in this phase.",
            "medium",
        ),
    ],
    missing=[
        _question(
            "m",
            1,
            "Health data compliance",
            "Who is responsible for the privacy policy, health-data consent and store compliance review?",
            "Health data carries legal requirements that the brief does not assign to anyone.",
            "high",
        ),
        _question(
            "m",
            2,
            "QA + device coverage",
            "Which devices and iOS versions must be tested before release?",
            "The brief removes QA while still promising a paid App Store release.",
            "high",
        ),
    ],
    risk_flags=[
        "QA explicitly excluded from a paid release",
        "Health-data compliance owner unassigned",
    ],
    summary=(
        "A six-week iOS fitness MVP with a stated $18,000 budget. Commercial terms are clearer "
        "than most, but compliance and release ownership are dangerously loose."
    ),
    verdict=(
        "Conditional. The money and timeline are real, but QA is excluded and health-data "
        "compliance has no owner. Resolve both before committing to the App Store date."
    ),
)

LUMEN_ANALYSIS = _analysis(
    confirmed=[
        _confirmed(1, "Brand + design system", "Strategy, visual identity and a 24-page design system are defined."),
        _confirmed(2, "Fixed timeline + review gates", "Eight weeks with two structured review rounds is explicit."),
        _confirmed(3, "Approved commercial terms", "$12,000 split 50% upfront and 50% on handover."),
        _confirmed(4, "Source file handover", "Editable Figma source files are explicitly included."),
    ],
    unclear=[
        _question(
            "u",
            1,
            "Social template scope",
            "Are social templates part of this phase or a separate follow-on?",
            "The brief mentions them casually. That is how unscoped work enters a signed project.",
            "medium",
        ),
    ],
    missing=[],
    risk_flags=["Social templates mentioned without a scope decision"],
    summary=(
        "A tightly written brand system with a fixed fee, staged payments, review gates and "
        "source-file handover. One optional add-on is mentioned without a decision."
    ),
    verdict=(
        "Signable. Deliverables, money and review rounds are explicit. Confirm that social "
        "templates are out of scope, then lock the statement of work."
    ),
)


def build_demo_projects(session_id: str) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    specs = [
        {
            "title": "Woofly — marketplace MVP",
            "client_name": "Maya Chen · Woofly",
            "status": "pending_client",
            "brief": WOOFLY_BRIEF,
            "analysis": WOOFLY_ANALYSIS,
            "created": now - timedelta(days=3, hours=4),
            "updated": now - timedelta(minutes=12),
            "submitted": None,
        },
        {
            "title": "Atlas — 6-week fitness MVP",
            "client_name": "Derek Alvarez · Atlas",
            "status": "drafting",
            "brief": ATLAS_BRIEF,
            "analysis": ATLAS_ANALYSIS,
            "created": now - timedelta(days=2, hours=3),
            "updated": now - timedelta(hours=6),
            "submitted": None,
        },
        {
            "title": "Lumen — brand system",
            "client_name": "Priya Raman · Lumen Studio",
            "status": "accepted",
            "brief": LUMEN_BRIEF,
            "analysis": LUMEN_ANALYSIS,
            "created": now - timedelta(days=9),
            "updated": now - timedelta(days=2),
            "submitted": now - timedelta(days=2, hours=4),
        },
    ]

    records: list[dict[str, Any]] = []
    for spec in specs:
        state = {
            "analysis": spec["analysis"],
            "client_answers": {},
            "client_submission": None,
        }
        if spec["submitted"]:
            state["client_submission"] = {
                "submitted_at": spec["submitted"].isoformat(),
                "respondent_email": None,
            }
        records.append(
            {
                "id": str(uuid4()),
                "session_id": session_id,
                "freelancer_email": None,
                "title": spec["title"],
                "client_name": spec["client_name"],
                "status": spec["status"],
                "client_token": str(uuid4()),
                "brief_text": spec["brief"],
                "health_score": spec["analysis"]["health_score"],
                "brief_state": state,
                "client_submitted_at": spec["submitted"].isoformat() if spec["submitted"] else None,
                "created_at": spec["created"].isoformat(),
                "updated_at": spec["updated"].isoformat(),
            }
        )
    return records


async def ensure_seeded(repo: Any, session_id: str) -> None:
    """Seed one beautiful demo pipeline per new silent session (idempotent)."""
    if not settings.seed_demo or session_id in _SEEDED_SESSIONS:
        return

    existing = await repo.list_for_session(session_id)
    if existing:
        _SEEDED_SESSIONS.add(session_id)
        return

    async with _SEED_LOCK:
        if session_id in _SEEDED_SESSIONS:
            return
        existing = await repo.list_for_session(session_id)
        if existing:
            _SEEDED_SESSIONS.add(session_id)
            return
        created = 0
        for record in build_demo_projects(session_id):
            await repo.create(record)
            created += 1
        _SEEDED_SESSIONS.add(session_id)
        logger.info("Seeded %s demo briefs for session %s", created, session_id[:8])
