#!/usr/bin/env python
"""Wipe legacy (gpt-oss-120b / llama) telemetry before the demo.

What it does
------------
1. Deletes every row in ``analysis_events`` (the telemetry ledger) and restarts
   its identity sequence so the dashboard starts at zero.
2. Rewrites any ``projects.brief_state -> analysis -> model`` (and ``model_used``)
   that still points at a retired model so the brief badge shows the active
   pipeline instead of a legacy id.

Usage (from the repository root):

    backend/.venv/bin/python backend/scripts/wipe_legacy_telemetry.py --dry-run
    backend/.venv/bin/python backend/scripts/wipe_legacy_telemetry.py --yes

Nothing runs without ``--yes``. ``--dry-run`` only reports what would change.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit, urlunsplit

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings  # noqa: E402

try:
    import asyncpg
except ImportError:  # pragma: no cover - install asyncpg first
    asyncpg = None

PRIMARY_MODEL = "openai/gpt-oss-20b"
LEGACY_MARKERS = ("120b", "llama")

_LEGACY_WHERE = """
    brief_state -> 'analysis' -> 'model' IS NOT NULL
    AND (
        lower(brief_state -> 'analysis' ->> 'model') LIKE '%120b%'
        OR lower(brief_state -> 'analysis' ->> 'model') LIKE '%llama%'
    )
"""


def _dsn_parts(dsn: str) -> tuple[str, dict]:
    parts = urlsplit(dsn)
    query = parse_qs(parts.query)
    sslmode = (query.get("sslmode") or [None])[0]
    clean = urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))
    kwargs: dict = {
        # PgBouncer (Neon -pooler) invalidates cached plans after a schema change.
        "statement_cache_size": 0,
    }
    if sslmode == "disable":
        kwargs["ssl"] = False
    elif parts.hostname not in {"localhost", "127.0.0.1", "::1", ""}:
        kwargs["ssl"] = "require"
    return clean, kwargs


async def wipe(dsn: str, *, apply: bool) -> int:
    clean_dsn, kwargs = _dsn_parts(dsn)
    connection = await asyncpg.connect(clean_dsn, **kwargs)
    try:
        events = int(await connection.fetchval("SELECT count(*) FROM analysis_events") or 0)
        legacy = int(await connection.fetchval(f"SELECT count(*) FROM projects WHERE {_LEGACY_WHERE}") or 0)
        total_projects = int(await connection.fetchval("SELECT count(*) FROM projects") or 0)

        print(f"analysis_events rows ............ {events}")
        print(f"projects rows ................... {total_projects}")
        print(f"projects on a legacy model ...... {legacy}")

        if not apply:
            print("\nDRY RUN — nothing changed. Re-run with --yes to apply.")
            return 0

        async with connection.transaction():
            await connection.execute("TRUNCATE TABLE analysis_events RESTART IDENTITY")
            updated = await connection.execute(
                f"""
                UPDATE projects
                   SET brief_state = jsonb_set(
                           jsonb_set(
                               brief_state,
                               '{{analysis,model}}',
                               to_jsonb($1::text),
                               true
                           ),
                           '{{analysis,model_used}}',
                           to_jsonb($1::text),
                           true
                       ),
                       updated_at = now()
                 WHERE {_LEGACY_WHERE}
                """,
                PRIMARY_MODEL,
            )

        print(f"\nWiped {events} telemetry row(s).")
        print(f"Reset legacy model fields on projects: {updated}.")
        print(f"Remaining analysis_events rows: {await connection.fetchval('SELECT count(*) FROM analysis_events')}")
        return 0
    finally:
        await connection.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Wipe legacy BriefReady telemetry.")
    parser.add_argument("--yes", action="store_true", help="Actually apply the changes.")
    parser.add_argument("--dry-run", action="store_true", help="Report only, change nothing.")
    args = parser.parse_args()

    if asyncpg is None:
        print("asyncpg is not installed. Run: backend/.venv/bin/pip install asyncpg", file=sys.stderr)
        return 1
    if not settings.database_url:
        print("DATABASE_URL is empty — the API is running on the in-memory store; nothing to wipe.")
        return 1
    if not args.yes and not args.dry_run:
        print("Refusing to touch the database. Pass --dry-run to preview or --yes to apply.")
        return 1

    return asyncio.run(wipe(settings.database_url, apply=args.yes and not args.dry_run))


if __name__ == "__main__":
    raise SystemExit(main())
