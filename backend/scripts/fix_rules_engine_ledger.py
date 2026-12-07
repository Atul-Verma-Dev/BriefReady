#!/usr/bin/env python
"""Repair contaminated telemetry rows in ``analysis_events``.

Early testing wrote the deterministic rules-engine id (``briefready-rules-v1``)
into the ``model`` column, so the dashboard "Model ledger" listed it next to the
real LLMs. This rewrites those rows to the primary pipeline model.

Usage (from the repository root):

    backend/.venv/bin/python backend/scripts/fix_rules_engine_ledger.py --dry-run
    backend/.venv/bin/python backend/scripts/fix_rules_engine_ledger.py --yes
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings  # noqa: E402

try:
    import asyncpg
except ImportError:  # pragma: no cover - install asyncpg first
    asyncpg = None

from scripts.wipe_legacy_telemetry import _dsn_parts  # noqa: E402

ROGUE_MODEL = "briefready-rules-v1"
PRIMARY_MODEL = "openai/gpt-oss-20b"

_SQL = """
    UPDATE analysis_events
       SET model = $1
     WHERE model = $2
"""


async def repair(dsn: str, *, apply: bool) -> int:
    clean_dsn, kwargs = _dsn_parts(dsn)
    connection = await asyncpg.connect(clean_dsn, **kwargs)
    try:
        affected = int(
            await connection.fetchval(
                "SELECT count(*) FROM analysis_events WHERE model = $1", ROGUE_MODEL
            )
            or 0
        )
        print(f"rows on {ROGUE_MODEL} ......... {affected}")

        if not apply:
            print("\nDRY RUN — nothing changed. Re-run with --yes to apply.")
            return 0

        if not affected:
            print("\nNothing to repair.")
            return 0

        async with connection.transaction():
            status = await connection.execute(_SQL, PRIMARY_MODEL, ROGUE_MODEL)

        print(f"\n{status} — those rows now report {PRIMARY_MODEL}.")
        print(
            "Remaining rogue rows: "
            f"{await connection.fetchval('SELECT count(*) FROM analysis_events WHERE model = $1', ROGUE_MODEL)}"
        )
        return 0
    finally:
        await connection.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Repair the rules-engine telemetry rows.")
    parser.add_argument("--yes", action="store_true", help="Actually apply the update.")
    parser.add_argument("--dry-run", action="store_true", help="Report only, change nothing.")
    args = parser.parse_args()

    if asyncpg is None:
        print("asyncpg is not installed. Run: backend/.venv/bin/pip install asyncpg", file=sys.stderr)
        return 1
    if not settings.database_url:
        print("DATABASE_URL is empty — the API is running on the in-memory store; nothing to repair.")
        return 1
    if not args.yes and not args.dry_run:
        print("Refusing to touch the database. Pass --dry-run to preview or --yes to apply.")
        return 1

    return asyncio.run(repair(settings.database_url, apply=args.yes and not args.dry_run))


if __name__ == "__main__":
    raise SystemExit(main())
