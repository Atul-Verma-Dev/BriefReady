from __future__ import annotations

import json
import logging
import math
import re
import time
from typing import Any

import httpx
from pydantic import ValidationError

from .analysis import compute_health, utc_iso
from .config import settings
from .models import AIExtraction
from .telemetry import record_analysis_event

logger = logging.getLogger(__name__)

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"

# Fail-fast budget for the Groq request. Without this the request inherited a
# 60s/30s read timeout, so a stalled network left the user on a spinner for
# ~30s before the Gemini fallback was even attempted.
GROQ_TIMEOUT_SECONDS = 7.0
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

SYSTEM_PROMPT = """You are a strict data extraction engine. Output ONLY valid JSON matching the schema. No markdown formatting, no prose.

You are BriefReady's senior scope-risk analyst. You protect freelancers and small agencies from unpaid scope creep.

Read the client brief and return ONE JSON object. No markdown, no commentary, no code fences.

The JSON object must match this schema exactly:
{
  "summary": "one or two blunt sentences about what is really being asked for",
  "confirmed": [{"label": "short noun phrase", "detail": "what the brief explicitly commits to"}],
  "unclear": [{"label": "short noun phrase", "question": "a direct question the client can answer", "why": "the commercial risk if unanswered", "severity": "critical|high|medium|low"}],
  "missing": [{"label": "short noun phrase", "question": "a direct question the client can answer", "why": "the commercial risk if unanswered", "severity": "critical|high|medium|low"}],
  "risk_flags": ["short, specific red flag"],
  "verdict": "a blunt signability verdict in at most 3 sentences"
}

IMPACT TIERS — severity is the impact tier, and the health score is weighted by it. Never rate every gap the same.
- critical = CONTRACTUAL PILLAR. Reserve this EXCLUSIVELY for a missing macro-level contractual pillar: (a) Total Project Price / Budget, (b) Overall Final Deadline, or (c) a complete lack of IP / ownership / usage-rights terms. Nothing else qualifies. Never more than one critical item, and zero when all three pillars are present.
- EXPLICIT PROHIBITION: you are FORBIDDEN from tagging operational or functional detail as critical. Specific payment gateways (Stripe, PayPal, Razorpay…), shipping and tax rules, tech stack choices, hosting or infrastructure costs, integrations, analytics, support hours, content supply, and individual feature requirements are operational detail, never critical. Tag those as high or medium.
- high = HIGH IMPACT: missing major functional boundaries — whether payment/checkout is in scope at all, shipping rules, delivery mechanics, acceptance criteria or sign-off process, core deliverable definition, payment schedule. Vendor selection is not a high-impact boundary; see OPERATIONAL SEVERITY below.
- medium = MEDIUM IMPACT: operational gaps — hosting, support/maintenance window, analytics, integrations, minor tech stack questions, content supply.
- low = LOW IMPACT: target-audience nuance, brand colours, minor stylistic or page preferences.
- If you are torn between critical and high, choose high. Escalating an operational gap to critical is a scoring failure.

Risk-weighted health score, for your own calibration (start at 100):
- High impact: missing costs 10-15 points each, unclear costs 4-5 points each.
- Medium impact: missing costs 4-6 points each, unclear costs 2-3 points each.
- Low impact: missing costs 1-2 points each, unclear costs 1 point each.
A detailed commercial brief with only a few medium/low gaps still scores 75-85. One missing critical item caps the whole score at 65, so a well-specified brief must come out with zero critical items.

IGNORE ACKNOWLEDGED GAPS: If the author explicitly lists pending questions, "clarifications required," or open items (e.g., "Which payment gateway should we use?", "Is the budget sufficient?"), do NOT extract these as missing variables. The author is already aware of these gaps. Only extract unpriced risks or operational gaps that the author has BLINDLY missed or failed to consider.
- An item the author has already surfaced is at most an unclear item when the answer changes scope materially, and even then it must be phrased as a decision to confirm, never as a gap the author overlooked.
- Never deduct for a question the brief itself asks. A section titled "Clarifications Required", "Open Questions", "Assumptions", "TBD" or "Next Steps" is evidence of diligence, not of missing scope. Do not convert its list into the missing array.
- A brief may state a known gap honestly ("payment provider not yet chosen", "budget to be confirmed in phase 2"). Treat that as disclosed scope, not as an omission.
- Score a brief that discloses its own open items higher than an equally detailed brief that hides them; disclosure is a signable quality.

OPERATIONAL SEVERITY: if a macro budget (a total project price, a range, or a funded phase) is stated, then missing specific vendor or implementation choices — which payment gateway, which shipping provider, which ESP, which hosting tier, which analytics tool, which auth library — are strictly MEDIUM or LOW severity. They are never high and never critical, because the money and the boundaries are already agreed. Choose medium when the choice affects launch readiness, low when it is a substitution detail. Only when NO budget figure exists may a missing payment or delivery mechanism rise to high, and even then it stays operational detail.

IN-DEPTH FIRST PASS — do the whole job in this response.
- Pass 1 is the only mining pass. Surface every genuine commercial gap now: missing deliverables, budget and payment ambiguity, timeline ambiguity, acceptance and revision traps, ownership and handover, and hidden operational work.
- Use the full width of the schema when the brief earns it: up to 4 unclear items and up to 5 missing items. Do not hold findings back for a later round.
- Never split one gap into several items to look thorough. One decision per item.
- Later negotiation rounds may only evaluate the items you ask here, so a shallow first pass permanently hides risk.

Rules:
- confirmed: 2-5 items. Only facts explicitly present in the brief. Never invent a budget, date or deliverable.
- unclear: 1-4 items. Things mentioned but ambiguous or contradictory.
- missing: 1-5 items. Scope variables that are completely absent (money, date, acceptance, revisions, ownership). Never restate an item the author already asked about or listed as open; if nothing is genuinely absent, return fewer items rather than padding the array with the author's own questions.
- risk_flags: 2-5 specific phrases. No generic advice.
- severity must be one of critical, high, medium, low, and critical is reserved for the three contractual pillars above. With a stated macro budget, vendor choices are medium or low.
- Questions must be answerable by a non-technical client in one message.
- The verdict must state whether the scope is signable and why, without hedging.
- If the brief is extremely vague, say so; do not fill gaps with assumptions.
- Judge only the brief supplied in this request. Never carry over findings from an earlier version of it.
"""

# ── Token router: Groq's free tier is 8,000 TPM, and TPM bills prompt + completion.
# Math at 1 token ≈ 4 characters, measured from the strings `_groq_extract` sends:
#   SYSTEM_PROMPT .......... 5,930 chars ≈ 1,483 tokens
#   static user wrapper ....    33 chars ≈     9 tokens  ('CLIENT BRIEF (verbatim):\n"""\n…\n"""')
#   input overhead ......... 5,963 chars ≈ 1,491 tokens
#   completion reserve .....             1,900 tokens  (max_tokens in _post_groq)
#   brief budget = 8,000 − 1,491 − 1,900 = 4,609 tokens → 18,436 chars, floored to 18,000.
GROQ_TPM_LIMIT_TOKENS = 8000
GROQ_COMPLETION_RESERVE_TOKENS = 1900
_CHARS_PER_TOKEN = 4
_GROQ_STATIC_INPUT_CHARS = len(SYSTEM_PROMPT) + 33
GROQ_BRIEF_TOKEN_BUDGET = (
    GROQ_TPM_LIMIT_TOKENS
    - GROQ_COMPLETION_RESERVE_TOKENS
    - -(-_GROQ_STATIC_INPUT_CHARS // _CHARS_PER_TOKEN)  # ceil(chars / 4)
)
# 4,609 × 4 = 18,436 chars → floored to 18,000 for a ~109-token safety margin.
SAFE_CHARACTER_THRESHOLD = GROQ_BRIEF_TOKEN_BUDGET * _CHARS_PER_TOKEN // 1000 * 1000

_RISK_RULES: list[tuple[str, str]] = [
    (r"\bunlimited revisions?\b|\buntil (?:we'?re|you'?re|i'?m) (?:happy|satisfied)\b", "Unbounded revision clause"),
    (r"\b(exposure|equity|revenue share|royalt(?:y|ies))\b", "Exposure or deferred compensation instead of cash"),
    (r"\b(asap|end of (?:the )?(?:day|week)|by tomorrow|tonight|immediately)\b", "Compressed timeline with no fixed date"),
    (r"\b(simple|quick|easy|just a few)\b", "Effort minimisation language"),
    (r"\b(clone|same as|like [A-Z][A-Za-z]+|similar to)\b", "Borrowed reference without a requirements breakdown"),
    (r"we'?ll know it when we see it|make it pop|wow factor", "Subjective acceptance criteria"),
    (r"\b(flexible budget|budget is flexible|open on budget)\b", "Budget is not anchored to a number"),
    (r"\b(no qa|skip testing|no docs|no documentation)\b", "Quality work explicitly removed from scope"),
]

_DELIVERABLES: list[tuple[str, str]] = [
    ("marketplace", "two-sided marketplace"),
    ("booking", "booking platform"),
    ("mobile app", "mobile app"),
    ("web app", "web application"),
    ("website", "website"),
    ("landing page", "landing page"),
    ("dashboard", "dashboard"),
    ("design system", "design system"),
    ("brand", "brand system"),
    ("logo", "logo suite"),
    ("api", "API"),
    ("mvp", "MVP"),
    ("app", "application"),
]

_FEATURES = [
    "booking",
    "payments",
    "stripe",
    "chat",
    "notifications",
    "profiles",
    "analytics",
    "authentication",
    "login",
    "dashboard",
    "cms",
    "api",
    "search",
    "scheduling",
    "matching",
]


DEFAULT_RETRY_AFTER_SECONDS = 20
UNAVAILABLE_RETRY_AFTER_SECONDS = 10
DAILY_RETRY_AFTER_SECONDS = 60
RETRY_MIN_SECONDS = 5
RETRY_MAX_SECONDS = 90


class AIRateLimited(Exception):
    """A live provider rate-limited us (HTTP 429). No rules fallback is allowed."""

    def __init__(
        self,
        retry_after: int = DEFAULT_RETRY_AFTER_SECONDS,
        quota_scope: str = "minute",
    ) -> None:
        super().__init__(
            "Daily AI request limit reached — please try again later."
            if quota_scope == "day"
            else "Too many requests — please try again later."
        )
        self.retry_after = max(1, int(retry_after))
        self.quota_scope = "day" if quota_scope == "day" else "minute"


class AIUnavailable(Exception):
    """Every live provider failed for a non-rate-limit reason."""

    def __init__(self, retry_after: int = UNAVAILABLE_RETRY_AFTER_SECONDS) -> None:
        super().__init__(
            "AI analysis is temporarily busy — please try again in a moment."
        )
        self.retry_after = max(1, int(retry_after))


def live_ai_required() -> bool:
    """A configured key, or production, forbids the deterministic rules result.

    The local engine stays available only for keyless, non-production runs
    (tests and local demos), so it can never write telemetry in production.
    """
    return bool(settings.groq_api_key or settings.gemini_api_key) or (
        settings.environment == "production"
    )


def _clamp_retry_seconds(value: float) -> int:
    """Per-minute waits stay useful: 5s minimum, 90s maximum."""
    return min(max(int(math.ceil(value)), RETRY_MIN_SECONDS), RETRY_MAX_SECONDS)


def _gemini_rate_limit_details(response: httpx.Response) -> tuple[int | None, bool]:
    """Read Gemini's error.details: (RetryInfo delay, daily quota hit).

    Never raises: a non-JSON body simply means "no detail found".
    """
    try:
        payload = response.json()
    except Exception:  # noqa: BLE001 - a 429 body may not be JSON at all
        return None, False

    details = ((payload or {}).get("error") or {}).get("details") or []
    if not isinstance(details, list):
        return None, False

    delay: int | None = None
    daily = False
    for item in details:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("@type") or "")
        if kind.endswith("RetryInfo") and delay is None:
            raw = str(item.get("retryDelay") or "").strip().rstrip("sS").strip()
            try:
                delay = int(math.ceil(float(raw)))
            except (TypeError, ValueError):
                delay = None
        if kind.endswith("QuotaFailure"):
            violations = item.get("violations") or []
            if not isinstance(violations, list):
                continue
            for violation in violations:
                if not isinstance(violation, dict):
                    continue
                haystack = " ".join(
                    str(violation.get(key) or "")
                    for key in ("quotaId", "quotaMetric", "description", "subject")
                ).lower()
                if "perday" in haystack or "per day" in haystack:
                    daily = True
    return delay, daily


def parse_rate_limit(response: httpx.Response) -> tuple[int, str]:
    """Return (retry_after_seconds, quota_scope) for an upstream 429.

    Priority: Retry-After header, Gemini RetryInfo, daily QuotaFailure, default.
    """
    header = (response.headers.get("retry-after") or "").strip()
    if header:
        try:
            return _clamp_retry_seconds(float(header)), "minute"
        except (TypeError, ValueError):
            pass

    delay, daily = _gemini_rate_limit_details(response)
    if daily:
        return DAILY_RETRY_AFTER_SECONDS, "day"
    if delay is not None:
        return _clamp_retry_seconds(delay), "minute"
    return DEFAULT_RETRY_AFTER_SECONDS, "minute"


class _ModelUnavailable(Exception):
    """Raised when Groq reports a retired or unknown model id."""


class _SchemaValidationError(Exception):
    """Raised when every model candidate returned JSON that failed Pydantic."""

    def __init__(self, message: str, *, model: str | None, attempts: int) -> None:
        super().__init__(message)
        self.model = model
        self.attempts = attempts


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _sentence(text: str, keywords: list[str], fallback: str = "") -> str:
    for chunk in re.split(r"(?<=[.!?])\s+|\n+", text or ""):
        lowered = chunk.lower()
        if any(keyword in lowered for keyword in keywords):
            sentence = _clean(chunk)
            if not sentence:
                continue
            return sentence[:257] + "…" if len(sentence) > 260 else sentence
    return fallback


def _question(label: str, question: str, why: str, severity: str) -> dict[str, str]:
    return {
        "label": label[:90],
        "question": question[:260],
        "why": why[:260],
        "severity": severity,
    }


def _model_candidates() -> list[str]:
    """Primary pipeline only: one model, no legacy 120b/llama candidates.

    If Groq itself is unavailable the caller falls through to the Gemini pipeline
    (and finally the deterministic local analyst), never to a retired model id.
    """
    candidates = [
        settings.groq_model or "openai/gpt-oss-20b",
        "openai/gpt-oss-20b",
    ]
    seen: set[str] = set()
    ordered: list[str] = []
    for candidate in candidates:
        if candidate and candidate not in seen:
            seen.add(candidate)
            ordered.append(candidate)
    return ordered


def _extract_json(content: str) -> dict[str, Any]:
    text = content.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("No JSON object found in the model response.")
    return json.loads(text[start : end + 1])


async def _post_groq(
    client: httpx.AsyncClient,
    model: str,
    messages: list[dict[str, str]],
) -> str:
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.0,
        "max_tokens": 1900,
        "response_format": {"type": "json_object"},
    }
    if "gpt-oss" in model:
        # gpt-oss honours reasoning_effort; "low" is the lowest-latency setting.
        payload["reasoning_effort"] = "low"

    response = await client.post(
        GROQ_URL,
        headers={
            "Authorization": f"Bearer {settings.groq_api_key}",
            "Content-Type": "application/json",
        },
        json=payload,
    )

    if response.status_code in {400, 404}:
        body = response.text.lower()
        if any(
            token in body
            for token in (
                "decommissioned",
                "model_not_found",
                "does not exist",
                "invalid model",
                "model has been retired",
            )
        ):
            raise _ModelUnavailable(f"{model}: {response.text[:200]}")
    if response.status_code == 429:
        raise AIRateLimited(*parse_rate_limit(response))
    if response.status_code >= 400:
        raise RuntimeError(f"Groq HTTP {response.status_code}: {response.text[:300]}")

    payload = response.json()
    try:
        content = payload["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError("Groq returned an unexpected response shape.") from exc
    if not content:
        raise RuntimeError("Groq returned an empty completion.")
    return content


async def _groq_extract(
    brief: str,
) -> tuple[AIExtraction, str, int, bool]:
    """Return (extraction, model, validation_failures, recovered_after_repair)."""
    base_messages: list[dict[str, str]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "user",
            # The whole brief goes in: Groq only sees briefs under the 18,000
            # character TPM budget, so there is no truncation here.
            "content": f'CLIENT BRIEF (verbatim):\n"""\n{brief}\n"""',
        },
    ]
    last_error: Exception | None = None
    last_model: str | None = None
    validation_failures = 0

    async with httpx.AsyncClient(timeout=GROQ_TIMEOUT_SECONDS) as client:
        for model in _model_candidates():
            last_model = model
            messages = list(base_messages)
            for attempt in range(2):
                try:
                    content = await _post_groq(client, model, messages)
                except AIRateLimited:
                    raise
                except _ModelUnavailable as exc:
                    last_error = exc
                    logger.info("Groq model unavailable, trying next: %s", exc)
                    break
                except httpx.TimeoutException as exc:
                    # Do not spend a second GROQ_TIMEOUT_SECONDS on the next model
                    # candidate: a timeout means the network path is stalled, so
                    # abort the Groq pipeline and let Gemini take over at once.
                    raise RuntimeError(
                        f"Groq timed out after {GROQ_TIMEOUT_SECONDS:g}s ({model})."
                    ) from exc
                except Exception as exc:  # noqa: BLE001 - fall through to the next candidate
                    last_error = exc
                    logger.warning("Groq request failed (%s): %s", model, exc)
                    break

                try:
                    payload = _extract_json(content)
                    extraction = AIExtraction.model_validate(payload)
                    return extraction, model, validation_failures, attempt > 0
                except (json.JSONDecodeError, ValidationError, ValueError) as exc:
                    last_error = exc
                    validation_failures += 1
                    logger.warning(
                        "Pydantic rejected the %s response (%s/2): %s",
                        model,
                        attempt + 1,
                        str(exc)[:400],
                    )
                    if attempt == 0:
                        messages = base_messages + [
                            {"role": "assistant", "content": content[:6000]},
                            {
                                "role": "user",
                                "content": (
                                    "That response failed schema validation: "
                                    f"{str(exc)[:900]}. Return the corrected complete JSON object "
                                    "only. Every unclear and missing item needs label, question, why "
                                    "and severity. No markdown, no commentary."
                                ),
                            },
                        ]
                        continue
                    break

    if validation_failures:
        raise _SchemaValidationError(
            f"Groq extraction failed schema validation: {last_error}",
            model=last_model,
            attempts=validation_failures,
        )
    raise RuntimeError(f"Groq extraction failed: {last_error}")


async def _post_gemini(
    client: httpx.AsyncClient,
    model: str,
    brief: str,
) -> str:
    """Second pipeline: Gemini Flash Lite, constrained to a JSON object."""
    prompt_parts: list[str] = [SYSTEM_PROMPT]
    # Gemini Flash Lite has a 1M-token window: the stored brief is sent uncut
    # (up to 300,000 characters). No 12k truncation.
    prompt_parts.append(f'CLIENT BRIEF (verbatim):\n"""\n{brief}\n"""')

    response = await client.post(
        GEMINI_URL.format(model=model),
        headers={
            "x-goog-api-key": settings.gemini_api_key or "",
            "Content-Type": "application/json",
        },
        json={
            "contents": [{"role": "user", "parts": [{"text": "\n\n".join(prompt_parts)}]}],
            "generationConfig": {
                "temperature": 0.0,
                "maxOutputTokens": 2400,
                "responseMimeType": "application/json",
            },
        },
    )

    if response.status_code in {400, 404}:
        body = response.text.lower()
        if any(
            token in body
            for token in ("not found", "not supported", "invalid model", "unknown model")
        ):
            raise _ModelUnavailable(f"{model}: {response.text[:200]}")
    if response.status_code == 429:
        raise AIRateLimited(*parse_rate_limit(response))
    if response.status_code >= 400:
        raise RuntimeError(f"Gemini HTTP {response.status_code}: {response.text[:300]}")

    payload = response.json()
    try:
        parts = payload["candidates"][0]["content"]["parts"]
        content = "".join(str(part.get("text") or "") for part in parts)
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError("Gemini returned an unexpected response shape.") from exc
    if not content.strip():
        raise RuntimeError("Gemini returned an empty completion.")
    return content


async def _gemini_extract(
    brief: str,
) -> tuple[AIExtraction, str, int]:
    """Return (extraction, model, validation_failures) from the fallback engine."""
    model = settings.gemini_model
    last_error: Exception | None = None
    validation_failures = 0

    # A cold TLS handshake can be slow; 30s total still fits Vercel's 60s budget.
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
        for attempt in range(2):
            try:
                content = await _post_gemini(client, model, brief)
            except httpx.TimeoutException:
                raise
            except httpx.TransportError as exc:
                # One clean retry for a transient connect/reset, never for a timeout.
                logger.warning("Gemini transport error, retrying once: %s", exc)
                content = await _post_gemini(client, model, brief)
            try:
                extraction = AIExtraction.model_validate(_extract_json(content))
                return extraction, model, validation_failures
            except (json.JSONDecodeError, ValidationError, ValueError) as exc:
                last_error = exc
                validation_failures += 1
                logger.warning(
                    "Pydantic rejected the %s response (%s/2): %s",
                    model,
                    attempt + 1,
                    str(exc)[:400],
                )
                if attempt == 0:
                    # One repair pass, same contract as the Groq pipeline.
                    brief = (
                        brief
                        + "\n\nYour previous JSON failed schema validation: "
                        + str(exc)[:900]
                        + ". Return the corrected complete JSON object only."
                    )

    raise _SchemaValidationError(
        f"Gemini extraction failed schema validation: {last_error}",
        model=model,
        attempts=validation_failures,
    )


# ── Generic JSON completion (Round 3: anchored delta review) ──────────────────
# Used by the negotiation loop when the prompt is not the brief-extraction one.
# Same failover order as the extractor: Groq → Gemini → caller's deterministic
# fallback. Strict 5s budget so a stalled provider can never hold the request.
GENERIC_TIMEOUT_SECONDS = 5.0


async def _post_groq_generic(
    client: httpx.AsyncClient,
    model: str,
    system_prompt: str,
    user_content: str,
    max_tokens: int,
) -> str:
    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        "temperature": 0.0,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    if "gpt-oss" in model:
        payload["reasoning_effort"] = "low"

    response = await client.post(
        GROQ_URL,
        headers={
            "Authorization": f"Bearer {settings.groq_api_key}",
            "Content-Type": "application/json",
        },
        json=payload,
    )
    if response.status_code in {400, 404}:
        body = response.text.lower()
        if any(
            token in body
            for token in (
                "decommissioned",
                "model_not_found",
                "does not exist",
                "invalid model",
                "model has been retired",
            )
        ):
            raise _ModelUnavailable(f"{model}: {response.text[:200]}")
    if response.status_code >= 400:
        raise RuntimeError(f"Groq HTTP {response.status_code}: {response.text[:300]}")
    try:
        return response.json()["choices"][0]["message"]["content"] or ""
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError("Groq returned an unexpected response shape.") from exc


async def _post_gemini_generic(
    client: httpx.AsyncClient,
    model: str,
    system_prompt: str,
    user_content: str,
    max_tokens: int,
) -> str:
    response = await client.post(
        GEMINI_URL.format(model=model),
        headers={
            "x-goog-api-key": settings.gemini_api_key or "",
            "Content-Type": "application/json",
        },
        json={
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": f"{system_prompt}\n\n{user_content}"}],
                }
            ],
            "generationConfig": {
                "temperature": 0.0,
                "maxOutputTokens": max_tokens,
                "responseMimeType": "application/json",
            },
        },
    )
    if response.status_code >= 400:
        raise RuntimeError(f"Gemini HTTP {response.status_code}: {response.text[:300]}")
    try:
        parts = response.json()["candidates"][0]["content"]["parts"]
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError("Gemini returned an unexpected response shape.") from exc
    return "".join(str(part.get("text") or "") for part in parts)


async def complete_json(
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int = 1200,
) -> tuple[str | None, str | None]:
    """Return (raw JSON text, model). (None, None) when every tier is down."""
    if settings.groq_api_key:
        try:
            async with httpx.AsyncClient(timeout=GENERIC_TIMEOUT_SECONDS) as client:
                for model in _model_candidates():
                    try:
                        content = await _post_groq_generic(
                            client, model, system_prompt, user_content, max_tokens
                        )
                    except _ModelUnavailable:
                        continue
                    except Exception as exc:  # noqa: BLE001 - try Gemini next
                        logger.info("Groq JSON completion failed (%s): %s", model, exc)
                        break
                    if content.strip():
                        return content, model
        except Exception as exc:  # noqa: BLE001 - never block the caller
            logger.info("Groq JSON completion unavailable: %s", exc)

    if settings.gemini_api_key:
        try:
            async with httpx.AsyncClient(timeout=GENERIC_TIMEOUT_SECONDS) as client:
                model = settings.gemini_model
                content = await _post_gemini_generic(
                    client, model, system_prompt, user_content, max_tokens
                )
                if content.strip():
                    return content, model
        except Exception as exc:  # noqa: BLE001 - the rules engine is the last resort
            logger.info("Gemini JSON completion unavailable: %s", exc)

    return None, None


BRIEF_MERGE_SYSTEM_PROMPT = """You merge client clarifications into a freelancer's project brief.

Rules:
- Return the COMPLETE updated brief as plain text. No headings, no commentary, no JSON, no code fences.
- Keep every requirement of the original brief. You may smooth wording, but never delete a requirement.
- Integrate each client answer into the sentence it resolves. Append a short labelled paragraph only for facts that genuinely add new scope.
- Never invent a fact the client did not provide.
- Keep the result under 2,500 words.
"""


def _answer_transcript(answers: list[dict[str, str]]) -> str:
    lines: list[str] = []
    for entry in answers:
        answer = _clean(entry.get("answer") or "")
        if not answer:
            continue
        label = _clean(entry.get("label") or "Scope detail")
        question = _clean(entry.get("question") or "")
        lines.append(f"- {label} (asked: {question}) -> {answer}" if question else f"- {label} -> {answer}")
    return "\n".join(lines)


def _append_answers(brief: str, answers: list[dict[str, str]]) -> str:
    lines = [brief.strip(), "", "Client clarifications (from the Q&A review):"]
    for entry in answers:
        answer = _clean(entry.get("answer") or "")
        if answer:
            lines.append(f"- {_clean(entry.get('label') or 'Scope detail')}: {answer}")
    return "\n".join(lines).strip()


async def merge_answers_into_brief(brief: str, answers: list[dict[str, str]]) -> str:
    """Fold client Q&A answers into the brief text so the Live Notebook shows them."""
    base = (brief or "").strip()
    usable = [entry for entry in (answers or []) if _clean(entry.get("answer") or "")]
    if not usable:
        return base

    fallback = _append_answers(base, usable)[:28000]
    if not settings.groq_api_key:
        return fallback

    transcript = _answer_transcript(usable)[:6000]
    messages = [
        {"role": "system", "content": BRIEF_MERGE_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": (
                f'ORIGINAL BRIEF:\n"""\n{base[:12000]}\n"""\n\n'
                f"CLIENT ANSWERS:\n{transcript}\n\n"
                "Return the complete integrated brief."
            ),
        },
    ]

    async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=5.0)) as client:
        for model in _model_candidates()[:2]:
            payload: dict[str, Any] = {
                "model": model,
                "messages": messages,
                "temperature": 0.0,
                "max_tokens": 1600,
            }
            if "gpt-oss" in model:
                payload["reasoning_effort"] = "low"
            try:
                response = await client.post(
                    GROQ_URL,
                    headers={
                        "Authorization": f"Bearer {settings.groq_api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
            except Exception as exc:  # noqa: BLE001 - the append fallback is always safe
                logger.warning("Brief merge request failed on %s: %s", model, exc)
                continue
            if response.status_code >= 400:
                logger.warning("Brief merge failed on %s: HTTP %s", model, response.status_code)
                continue
            try:
                content = response.json()["choices"][0]["message"]["content"]
            except (KeyError, IndexError, TypeError):
                continue
            merged = (content or "").strip()
            if len(merged) >= max(40, int(len(base) * 0.5)):
                return merged[:28000]

    logger.info("Using the deterministic answer append for the brief text.")
    return fallback


def _finalise(
    extraction: AIExtraction,
    engine: str,
    model: str | None,
    fallback: bool = False,
) -> dict[str, Any]:
    confirmed = [
        {
            "id": f"c-{index}",
            "label": _clean(item.label),
            "detail": _clean(item.detail),
            "question": None,
            "why": None,
            "severity": "low",
            "source": None,
            "answer": None,
            "answered_at": None,
        }
        for index, item in enumerate(extraction.confirmed, start=1)
    ]
    unclear = [
        {
            "id": f"u-{index}",
            "label": _clean(item.label),
            "detail": None,
            "question": _clean(item.question),
            "why": _clean(item.why),
            "severity": item.severity,
            "source": None,
            "answer": None,
            "answered_at": None,
        }
        for index, item in enumerate(extraction.unclear, start=1)
    ]
    missing = [
        {
            "id": f"m-{index}",
            "label": _clean(item.label),
            "detail": None,
            "question": _clean(item.question),
            "why": _clean(item.why),
            "severity": item.severity,
            "source": None,
            "answer": None,
            "answered_at": None,
        }
        for index, item in enumerate(extraction.missing, start=1)
    ]

    risk_flags: list[str] = []
    for raw in extraction.risk_flags:
        flag = _clean(raw)[:140]
        if flag and flag.lower() not in {existing.lower() for existing in risk_flags}:
            risk_flags.append(flag)

    return {
        "summary": _clean(extraction.summary),
        "confirmed": confirmed,
        "unclear": unclear,
        "missing": missing,
        "risk_flags": risk_flags[:6],
        "verdict": _clean(extraction.verdict),
        "engine": engine,
        "model": model,
        # The frontend badge reads exactly this key, never a hardcoded label.
        "model_used": model,
        "fallback": fallback,
        "analyzed_at": utc_iso(),
        "health_score": compute_health(missing, unclear, risk_flags),
        "question_count": len(unclear) + len(missing),
        "answered_count": 0,
    }


def heuristic_extraction(brief: str) -> AIExtraction:
    """Deterministic analyst used when Groq is unavailable — keeps the demo alive."""
    text = brief or ""
    lower = text.lower()
    confirmed: list[dict[str, str]] = []
    unclear: list[dict[str, str]] = []
    missing: list[dict[str, str]] = []
    risks: list[str] = []

    deliverable: str | None = None
    for keyword, label in _DELIVERABLES:
        if re.search(rf"\b{re.escape(keyword)}\b", lower):
            deliverable = label
            confirmed.append(
                {
                    "label": "Primary deliverable",
                    "detail": _sentence(text, [keyword], f"The brief asks for a {label}."),
                }
            )
            break

    named_features = [
        feature for feature in _FEATURES if re.search(rf"\b{re.escape(feature)}\b", lower)
    ]
    if len(named_features) >= 2:
        confirmed.append(
            {
                "label": "Named feature set",
                "detail": "Explicitly mentioned: "
                + ", ".join(dict.fromkeys(named_features[:6]))
                + ".",
            }
        )

    money = re.search(
        r"(?:[$€£]\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:k|usd|eur|gbp)\b)",
        text,
        re.IGNORECASE,
    )
    budget_sentence = _sentence(text, ["budget", "$", "€", "£", "usd", "eur", "gbp"])
    if money and ("budget" in lower or "fee" in lower or "cost" in lower or "price" in lower):
        confirmed.append(
            {
                "label": "Budget figure",
                "detail": budget_sentence
                or f"A figure of {money.group(0)} is mentioned in the brief.",
            }
        )
    elif re.search(r"\b(exposure|equity|revenue share|royalt(?:y|ies))\b", lower):
        missing.append(
            _question(
                "Budget & cash fee",
                "What is the cash fee and payment schedule for this phase, separate from future work?",
                "The brief offers exposure, equity or future upside instead of a measurable fee.",
                "critical",
            )
        )
        risks.append("Exposure or deferred compensation instead of a cash fee")
    else:
        missing.append(
            _question(
                "Budget ceiling",
                "What is the approved budget range for this phase, and what does it include?",
                "No budget is stated. You cannot price risk against an open number.",
                "critical",
            )
        )

    explicit_date = re.search(
        r"\b(?:by|before|due|launch(?:ing)?(?: on)?)\s+"
        r"(?:\d{1,2}(?:st|nd|rd|th)?\s+)?"
        r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
        r"|\b\d{4}-\d{2}-\d{2}\b|\bin\s+\d+\s+weeks?\b",
        lower,
    )
    compressed = re.search(
        r"\b(asap|end of (?:the )?(?:day|week)|this week|by tomorrow|tonight|immediately)\b",
        lower,
    )
    if explicit_date:
        confirmed.append(
            {
                "label": "Delivery window",
                "detail": _sentence(
                    text, ["by ", "deadline", "launch", "week", "month"], "A delivery window is stated."
                ),
            }
        )
    elif compressed:
        missing.append(
            _question(
                "Hard launch date",
                "What exact date must this go live, and what happens if platform review slips?",
                "The brief uses urgency instead of a date. Compression without a fixed date becomes unpaid overtime.",
                "critical",
            )
        )
        risks.append("Compressed timeline with no fixed launch date")
    else:
        missing.append(
            _question(
                "Hard launch date",
                "What exact date must this be live, and is that date fixed?",
                "No delivery date is stated, so success cannot be measured against time.",
                "high",
            )
        )

    if re.search(r"acceptance criteria|definition of done|sign[- ]off", lower):
        confirmed.append(
            {
                "label": "Acceptance criteria",
                "detail": _sentence(
                    text, ["acceptance", "definition of done", "sign-off", "sign off"]
                ),
            }
        )
    else:
        missing.append(
            _question(
                "Acceptance criteria",
                "What must be true for you to accept the work and release final payment?",
                "Without observable acceptance criteria, sign-off is subjective and can be withheld indefinitely.",
                "high",
            )
        )

    if re.search(
        r"we'?ll know it when we see it|make it pop|wow factor|world[- ]class", lower
    ):
        risks.append("Subjective acceptance language")

    if re.search(
        r"unlimited revisions?|until (?:we'?re|you'?re|i'?m) (?:happy|satisfied)", lower
    ):
        unclear.append(
            _question(
                "Revision ceiling",
                "How many revision rounds are included, and what starts a new change request?",
                "The brief requests unbounded revisions; that is an infinite liability.",
                "critical",
            )
        )
        risks.append("Unbounded revision clause")
    elif re.search(r"\b\d+\s+(?:rounds?|revisions?)\b", lower):
        confirmed.append(
            {
                "label": "Revision policy",
                "detail": _sentence(text, ["revision", "round"], "A finite revision policy is stated."),
            }
        )
    else:
        unclear.append(
            _question(
                "Revision rounds",
                "How many revision rounds are included before additional work is billed?",
                "No revision cap is defined. Feedback can expand without a change order.",
                "medium",
            )
        )

    reference = re.search(
        r"\b(?:like|similar to|clone of|same as|inspired by)\s+([A-Z][A-Za-z0-9&.'-]{2,})",
        text,
    )
    if reference and reference.group(1).lower() not in {"the", "this"}:
        reference_name = reference.group(1)
        unclear.append(
            _question(
                "Reference scope",
                f"Which specific elements of {reference_name} do you want, and which should we deliberately avoid?",
                "A brand reference is not a spec. Copying surface area without limits creates unbounded expectations.",
                "high",
            )
        )
        risks.append(f"Borrowed reference ({reference_name}) with no requirements breakdown")

    if not re.search(
        r"hosting|domain|app store|maintenance|ownership|handover|source files", lower
    ):
        missing.append(
            _question(
                "Post-launch ownership",
                "Who owns hosting, domains, store accounts and maintenance after handover?",
                "Recurring obligations are unassigned; they silently default to you.",
                "medium",
            )
        )

    if not re.search(
        r"deposit|upfront|milestone|50%|net \d+|invoice|payment schedule|paid in full", lower
    ) and not any(item["label"] == "Budget & cash fee" for item in missing):
        unclear.append(
            _question(
                "Payment schedule",
                "How is payment structured — deposit, milestones, and final invoice?",
                "A fee without a schedule still lets the client delay cash while consuming your capacity.",
                "high",
            )
        )

    for pattern, label in _RISK_RULES:
        if re.search(pattern, lower) and label not in risks:
            risks.append(label)

    confirmed = confirmed[:4]
    unclear = unclear[:4]
    missing = missing[:5]

    if not confirmed:
        confirmed.append(
            {
                "label": "Client intent",
                "detail": "A project request exists, but it names no concrete deliverable or commercial commitment.",
            }
        )

    summary = (
        f"{deliverable.title() if deliverable else 'An undefined product'} request with "
        f"{len(confirmed)} stated commitment(s). {len(missing)} critical variable(s) are absent "
        f"and {len(unclear)} point(s) remain ambiguous."
    )
    if len(summary) < 10:
        summary = "A brief was submitted, but it contains almost no enforceable project detail."

    missing_labels = [item["label"] for item in missing]
    if len(missing) >= 2:
        verdict = (
            f"Not signable yet. {missing_labels[0]} and {missing_labels[1]} are undefined, "
            "so the commercial risk cannot be priced. Close them before responding."
        )
    elif missing:
        verdict = (
            f"Conditional. {missing_labels[0]} is still undefined; resolve it before you "
            "commit to a delivery date."
        )
    else:
        verdict = (
            "Signable. The commercial variables are stated clearly enough to defend. "
            "Lock the revision and payment terms in writing."
        )

    risks = list(dict.fromkeys(risks))[:6]
    if not risks:
        risks = ["Verify revision limits and payment schedule before signing"]

    return AIExtraction(
        summary=summary[:600],
        confirmed=confirmed,
        unclear=unclear,
        missing=missing,
        risk_flags=risks,
        verdict=verdict[:400],
    )


async def analyze_brief(
    brief: str,
    repo: Any = None,
    brief_words: int = 0,
) -> dict[str, Any]:
    clean = (brief or "").strip()
    if len(clean) < 20:
        raise ValueError("Paste at least a sentence or two of the client brief.")

    words = brief_words or len(clean.split())
    started = time.perf_counter()
    # Remember a live 429 so it survives the Gemini attempt and the final raise.
    limited: AIRateLimited | None = None

    # Groq limit 8,000 tokens − 1,491-token system/static overhead − 1,900-token
    # completion reserve = 4,609 safe tokens ≈ 18,000 characters (see the router
    # constants above). Above that, the request would burn the whole minute budget
    # and return 429, so skip Groq and send the brief straight to Gemini.
    # Silent capacity routing: no error, no user-facing message.
    routed_past_groq = len(clean) > SAFE_CHARACTER_THRESHOLD
    if routed_past_groq:
        logger.info(
            "Brief is %s chars (> %s); routing past Groq to Gemini",
            len(clean),
            SAFE_CHARACTER_THRESHOLD,
        )

    if settings.groq_api_key and not routed_past_groq:
        try:
            extraction, model, failures, repaired = await _groq_extract(clean)
            latency_ms = int((time.perf_counter() - started) * 1000)
            logger.info("Groq extraction succeeded with %s in %sms", model, latency_ms)
            await record_analysis_event(
                repo,
                engine="groq",
                model=model,
                latency_ms=latency_ms,
                validation_failed=failures > 0,
                repaired=repaired,
                brief_words=words,
            )
            result = _finalise(extraction, engine="groq", model=model)
            result["latency_ms"] = latency_ms
            result["validation_failures"] = failures
            return result
        except AIRateLimited as exc:
            # Tier 1 is rate-limited: keep going to Tier 2, never to rules.
            limited = exc
            logger.warning("Groq rate limited; trying Gemini: %s", exc)
        except _SchemaValidationError as exc:
            latency_ms = int((time.perf_counter() - started) * 1000)
            logger.error(
                "Returning the safe fallback state after %s schema validation failure(s): %s",
                exc.attempts,
                exc,
            )
            await record_analysis_event(
                repo,
                engine="groq",
                model=exc.model,
                latency_ms=latency_ms,
                validation_failed=True,
                brief_words=words,
            )
        except Exception as exc:  # noqa: BLE001 - fall through to the Gemini pipeline
            logger.warning("Groq extraction unavailable, trying Gemini fallback: %s", exc)

    # ── Fallback pipeline: Gemini Flash Lite, same Pydantic contract ──────────
    if settings.gemini_api_key:
        try:
            extraction, model, failures = await _gemini_extract(clean)
            latency_ms = int((time.perf_counter() - started) * 1000)
            logger.warning(
                "%s; Gemini succeeded with %s in %sms",
                "Over the Groq TPM budget, routed to Gemini"
                if routed_past_groq
                else "Groq failed",
                model,
                latency_ms,
            )
            await record_analysis_event(
                repo,
                engine="gemini",
                model=model,
                latency_ms=latency_ms,
                validation_failed=failures > 0,
                repaired=failures > 0,
                brief_words=words,
            )
            result = _finalise(extraction, engine="gemini", model=model, fallback=True)
            result["latency_ms"] = latency_ms
            result["validation_failures"] = failures
            return result
        except AIRateLimited as exc:
            limited = exc
            logger.warning("Gemini rate limited: %s", exc)
        except _SchemaValidationError as exc:
            latency_ms = int((time.perf_counter() - started) * 1000)
            logger.error(
                "Gemini also failed schema validation after %s attempt(s): %s",
                exc.attempts,
                exc,
            )
            await record_analysis_event(
                repo,
                engine="gemini",
                model=exc.model,
                latency_ms=latency_ms,
                validation_failed=True,
                brief_words=words,
            )
        except Exception as exc:  # noqa: BLE001 - handled below by the live gate
            logger.warning("Gemini unavailable: %s", exc)

    # ── Production gate ───────────────────────────────────────────────────────
    # With any live key configured, or in production, the deterministic engine
    # never runs: it would write briefready-rules-v1 telemetry and persist a
    # rules result. The caller gets a retryable HTTP error instead.
    if live_ai_required():
        if limited is not None:
            # Re-raise the captured exception so quota_scope survives the tier hop.
            raise limited
        raise AIUnavailable()

    # Keyless, non-production only (tests, local demos).
    latency_ms = int((time.perf_counter() - started) * 1000)
    await record_analysis_event(
        repo,
        engine="heuristic",
        model="briefready-rules-v1",
        latency_ms=latency_ms,
        brief_words=words,
    )
    result = _finalise(
        heuristic_extraction(clean),
        engine="heuristic",
        model="briefready-rules-v1",
    )
    result["latency_ms"] = latency_ms
    return result
