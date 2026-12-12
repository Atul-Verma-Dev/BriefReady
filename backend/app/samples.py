"""Rotating sample briefs for the "Try Sample Data" button.

Five genuinely different messy client briefs. Each one is a realistic request
that hides a different commercial trap, so repeated clicks never show the same
scope twice in a row.

No database rows are created here: the API only returns text. The brief is
persisted (and therefore embedded) when the freelancer creates the workspace.
"""

from __future__ import annotations

import random
from typing import Any

SAMPLES: list[dict[str, str]] = [
    {
        "id": "sample-saas-clone",
        "title": "Nimbus — Stripe-style billing clone",
        "client_name": "Priya Raman · Nimbus",
        "brief_text": (
            "We need a simple Stripe clone for our SaaS. Basically the same as Stripe: checkout, "
            "subscriptions, invoices, customer portal, webhooks and a dashboard. It should be quick "
            "because we launch ASAP.\n\n"
            "Budget is flexible — we'll know the number once you tell us the estimate. Payment lands "
            "after the first paying customer, and there will be plenty of follow-on work for the right "
            "partner.\n\n"
            "We'll know it when we see it, so plan for a few tweaks after launch. Also integrate with "
            "everything (Stripe, PayPal, tax, accounting, email) and share a full timeline tonight."
        ),
    },
    {
        "id": "sample-store-redesign",
        "title": "Harper & Co — storefront redesign",
        "client_name": "Dan Whitfield · Harper & Co",
        "brief_text": (
            "Our Shopify store needs a redesign. Make it modern but keep it exactly the same. "
            "Product pages, collection pages, cart, checkout and the blog.\n\n"
            "We want unlimited revisions until we're happy — the last agency needed nine rounds and "
            "we still hated it. No need for testing or documentation, we'll QA it ourselves when it "
            "goes live next week.\n\n"
            "Quote us a fixed price for the whole thing including copywriting, photography and the "
            "email flows. Can you also handle support for the first year at no extra cost?"
        ),
    },
    {
        "id": "sample-mobile-mvp",
        "title": "Trailhead — mobile MVP on escrow",
        "client_name": "Sam Okoye · Trailhead",
        "brief_text": (
            "We're a small startup with a tight budget and need a mobile app MVP for iOS and Android. "
            "Hiking trails, offline maps, GPS tracking, social feed, in-app purchases and push "
            "notifications. Just a few screens, nothing fancy.\n\n"
            "We'd like to pay 20% on delivery and the rest once we raise our seed round. We can offer "
            "equity as well, since this could become a long-term partnership.\n\n"
            "Skip QA for now — we need it in the app stores by the end of the month. We'll decide the "
            "final feature list later, so build it flexible."
        ),
    },
    {
        "id": "sample-retainer",
        "title": "Vela — ongoing design retainer",
        "client_name": "Lena Fischer · Vela",
        "brief_text": (
            "We want a design partner on retainer. You'd be on call for whatever comes up: landing "
            "pages, ads, decks, product screens, sometimes brand work. Let's say a few days a month.\n\n"
            "We haven't fixed the deliverables or the hours yet — we'll figure that out as we go. Send "
            "a monthly number and we'll see. There may be more projects later if it works out.\n\n"
            "We need the first concepts by Friday. Make it pop. We'll know it when we see it, and "
            "we'd like as many revisions as it takes to get it right."
        ),
    },
    {
        "id": "sample-ai-dashboard",
        "title": "Northwind — AI analytics dashboard",
        "client_name": "Tom Alvarez · Northwind",
        "brief_text": (
            "Build us an AI analytics dashboard. It should ingest our data, forecast revenue, explain "
            "the numbers in plain English and send alerts. Simple enough for a good team.\n\n"
            "We don't have a spec or a budget yet — send a proposal and we'll pick a number. Payment "
            "is deferred until the dashboard proves it increased revenue by 10%. That is the "
            "acceptance criteria.\n\n"
            "Integrate with everything we use (HubSpot, Salesforce, Snowflake, BigQuery, Slack) and "
            "make it work on every device. Timeline is ASAP, and we'll add more features after launch."
        ),
    },
]

_INDEX = {sample["id"]: sample for sample in SAMPLES}


def _exclusion_list(exclude_ids: str | None, exclude_id: str | None) -> list[str]:
    """Merge both exclusion inputs into an ordered, de-duplicated list.

    The last entry is the most recently seen sample, which the cycle reset
    uses to rule out an immediate repeat.
    """
    ordered: list[str] = []
    for raw in (exclude_ids or "").split(","):
        value = raw.strip()
        if value and value not in ordered:
            ordered.append(value)
    single = (exclude_id or "").strip()
    if single and single not in ordered:
        ordered.append(single)
    return ordered


def pick_sample(
    exclude_id: str | None = None,
    exclude_ids: str | None = None,
) -> dict[str, Any]:
    """Return a random sample that is not in the exclusion set.

    With no exclusions the pick is fully random, so the first click is never
    pinned to one sample. When every sample is excluded the cycle resets to
    every sample except the most recently excluded one, so the brief the user
    just saw can never come back immediately.
    """
    excluded = _exclusion_list(exclude_ids, exclude_id)
    excluded_set = set(excluded)
    pool = [sample for sample in SAMPLES if sample["id"] not in excluded_set]
    if not pool and excluded:
        last = excluded[-1]
        pool = [sample for sample in SAMPLES if sample["id"] != last]
    if not pool:
        pool = SAMPLES
    choice = random.SystemRandom().choice(pool)
    return {
        "id": choice["id"],
        "title": choice["title"],
        "client_name": choice["client_name"],
        "brief_text": choice["brief_text"],
    }


def get_sample(sample_id: str) -> dict[str, Any] | None:
    sample = _INDEX.get((sample_id or "").strip())
    return dict(sample) if sample else None


def sample_count() -> int:
    return len(SAMPLES)
