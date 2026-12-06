from __future__ import annotations

import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

logger = logging.getLogger(__name__)

MODEL_FAMILY = "gpt-oss"
PRIMARY_MODEL = "openai/gpt-oss-20b"
SECONDARY_MODEL = "gemini-3.5-flash-lite"
EVENT_LIMIT = 5000


async def record_analysis_event(
    repo: Any,
    *,
    engine: str,
    model: str | None,
    latency_ms: int,
    validation_failed: bool = False,
    repaired: bool = False,
    brief_words: int = 0,
) -> None:
    """Persist one analysis attempt. Telemetry must never break an extraction."""
    if repo is None:
        return
    event = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "engine": engine or "unknown",
        "model": model,
        "latency_ms": max(0, int(latency_ms)),
        "validation_failed": bool(validation_failed),
        "repaired": bool(repaired),
        "brief_words": max(0, int(brief_words)),
    }
    try:
        await repo.record_analysis_event(event)
    except Exception as exc:  # noqa: BLE001 - telemetry is best-effort
        logger.warning("Could not persist telemetry event: %s", exc)


def _percentile(values: list[int], fraction: float) -> int:
    if not values:
        return 0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round((len(ordered) - 1) * fraction)))
    return int(ordered[index])


def _local_day(value: Any, tz_offset_minutes: int) -> str:
    """UTC timestamp -> the calendar day the browser actually displays.

    ``tz_offset_minutes`` is the browser's ``Date#getTimezoneOffset()`` (minutes
    UTC is ahead of local, so IST is -330). Grouping events by their raw UTC
    date made "today" lag by one day once local time crossed midnight.
    """
    text = str(value or "").strip()
    if not text:
        return "unknown"
    try:
        stamp = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return text[:10] if len(text) >= 10 else "unknown"
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return (stamp - timedelta(minutes=tz_offset_minutes)).date().isoformat()


async def telemetry_snapshot(repo: Any, tz_offset_minutes: int = 0) -> dict[str, Any]:
    events: list[dict[str, Any]] = []
    total_projects = 0
    if repo is not None:
        try:
            events = list(await repo.list_analysis_events(EVENT_LIMIT))
            total_projects = int(await repo.count_projects())
        except Exception as exc:  # noqa: BLE001 - dashboard should degrade, not crash
            logger.warning("Telemetry read failed: %s", exc)

    primary = [event for event in events if MODEL_FAMILY in str(event.get("model") or "")]
    groq_events = [event for event in events if event.get("engine") == "groq"]
    gemini_events = [
        event
        for event in events
        if event.get("engine") == "gemini" or "gemini" in str(event.get("model") or "")
    ]
    # The latency card is a primary-pipeline metric; fallback timing never pollutes it.
    latencies = [int(event.get("latency_ms") or 0) for event in primary]

    total = len(events)
    validation_failures = sum(1 for event in events if event.get("validation_failed"))
    repaired = sum(1 for event in events if event.get("repaired"))
    heuristic = sum(1 for event in events if event.get("engine") == "heuristic")
    groq = len(groq_events)

    models: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"model": "", "runs": 0, "latency_total": 0, "failures": 0}
    )
    for event in events:
        key = str(event.get("model") or "local-fallback")
        entry = models[key]
        entry["model"] = key
        entry["runs"] += 1
        entry["latency_total"] += int(event.get("latency_ms") or 0)
        if event.get("validation_failed"):
            entry["failures"] += 1

    model_rows = [
        {
            "model": entry["model"],
            "runs": entry["runs"],
            "avg_latency_ms": round(entry["latency_total"] / entry["runs"]) if entry["runs"] else 0,
            "failures": entry["failures"],
        }
        for entry in models.values()
    ]
    model_rows.sort(key=lambda row: row["runs"], reverse=True)

    local_today = (
        datetime.now(timezone.utc) - timedelta(minutes=tz_offset_minutes)
    ).date()
    buckets: dict[str, dict[str, int]] = {}
    for offset in range(6, -1, -1):
        day = (local_today - timedelta(days=offset)).isoformat()
        buckets[day] = {"date": day, "analyses": 0, "failures": 0}
    for event in events:
        day = _local_day(event.get("created_at"), tz_offset_minutes)
        if day in buckets:
            buckets[day]["analyses"] += 1
            if event.get("validation_failed"):
                buckets[day]["failures"] += 1

    primary_failures = sum(1 for event in primary if event.get("validation_failed"))
    last_event = events[0].get("created_at") if events else None

    def _pipeline(role: str, engine: str, model: str, rows: list[dict[str, Any]]) -> dict[str, Any]:
        latency = [int(row.get("latency_ms") or 0) for row in rows]
        return {
            "role": role,
            "engine": engine,
            "model": model,
            "runs": len(rows),
            "avg_latency_ms": round(sum(latency) / len(latency)) if latency else None,
            "failures": sum(1 for row in rows if row.get("validation_failed")),
        }

    pipelines = [
        _pipeline("Primary", "groq", PRIMARY_MODEL, primary),
        _pipeline("Secondary", "gemini", SECONDARY_MODEL, gemini_events),
    ]

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "model_family": MODEL_FAMILY,
        "total_briefs": total_projects,
        "total_analyses": total,
        "avg_latency_ms": round(sum(latencies) / len(latencies)) if latencies else None,
        "p95_latency_ms": _percentile(latencies, 0.95) if latencies else None,
        "validation_failures": primary_failures if primary else validation_failures,
        "hallucination_catch_rate": (
            round((validation_failures / total) * 1000) / 10 if total else 0.0
        ),
        "primary_success_rate": (
            round(((len(primary) - primary_failures) / len(primary)) * 1000) / 10
            if primary
            else None
        ),
        "repaired_responses": repaired,
        "groq_runs": groq,
        "gemini_runs": len(gemini_events),
        "fallback_runs": heuristic,
        "primary_runs": len(primary),
        "pipelines": pipelines,
        "trend_timezone_offset_minutes": tz_offset_minutes,
        "last_analysis_at": last_event,
        "models": model_rows[:6],
        "trend": list(buckets.values()),
    }
