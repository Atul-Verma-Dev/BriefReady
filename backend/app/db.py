from __future__ import annotations

import json
import logging
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit, urlunsplit
from uuid import UUID

try:
    import asyncpg
except ImportError:  # pragma: no cover - optional during local demo
    asyncpg = None

logger = logging.getLogger(__name__)

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "schema.sql"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).isoformat()
    return str(value)


def _to_dt(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return utcnow()


class MemoryRepository:
    """Perfect for demos and tests: identical contract, zero infrastructure."""

    kind = "memory"

    def __init__(self) -> None:
        self._records: dict[str, dict[str, Any]] = {}
        self._events: list[dict[str, Any]] = []
        self._names: dict[str, str] = {}
        self._accounts: dict[str, str] = {}
        self._session_emails: dict[str, str] = {}
        self._otps: dict[str, dict[str, Any]] = {}

    async def connect(self) -> None:
        return None

    async def close(self) -> None:
        return None

    async def init_schema(self) -> None:
        return None

    async def list_for_session(self, session_id: str) -> list[dict[str, Any]]:
        records = [
            record
            for record in self._records.values()
            if str(record.get("session_id")) == str(session_id)
        ]
        records.sort(key=lambda item: str(item.get("updated_at") or ""), reverse=True)
        return deepcopy(records)

    async def list_for_workspace(
        self, session_id: str, email: str | None = None
    ) -> list[dict[str, Any]]:
        """This session's briefs plus every brief already owned by the email.

        Claiming merges histories instead of replacing them: the anonymous session's
        projects are added to the account, and the account's older projects stay.
        """
        wanted = str(email).strip().lower() if email else None
        records: list[dict[str, Any]] = []
        seen: set[str] = set()
        for record in self._records.values():
            owner = str(record.get("freelancer_email") or "").strip().lower() or None
            in_session = str(record.get("session_id")) == str(session_id)
            if not (in_session or (wanted and owner == wanted)):
                continue
            key = str(record.get("id"))
            if key in seen:
                continue
            seen.add(key)
            records.append(deepcopy(record))
        records.sort(key=lambda item: str(item.get("updated_at") or ""), reverse=True)
        return records

    async def get(self, project_id: str) -> dict[str, Any] | None:
        record = self._records.get(str(project_id))
        return deepcopy(record) if record else None

    async def get_by_token(self, token: str) -> dict[str, Any] | None:
        for record in self._records.values():
            if str(record.get("client_token")) == str(token):
                return deepcopy(record)
        return None

    async def create(self, record: dict[str, Any]) -> dict[str, Any]:
        self._records[str(record["id"])] = deepcopy(record)
        return deepcopy(record)

    async def update(self, project_id: str, fields: dict[str, Any]) -> dict[str, Any] | None:
        record = self._records.get(str(project_id))
        if not record:
            return None
        record.update(deepcopy(fields))
        record["updated_at"] = iso(utcnow())
        return deepcopy(record)

    async def delete(self, project_id: str) -> bool:
        return self._records.pop(str(project_id), None) is not None

    async def attach_email(self, session_id: str, email: str) -> int:
        count = 0
        stamp = iso(utcnow())
        for record in self._records.values():
            if str(record.get("session_id")) == str(session_id):
                record["freelancer_email"] = email
                record["updated_at"] = stamp
                count += 1
        return count

    async def claim_email(self, session_id: str, email: str) -> int:
        """Merge-safe claim: never touches rows owned by a different account."""
        wanted = str(email).strip().lower()
        stamp = iso(utcnow())
        count = 0
        for record in self._records.values():
            if str(record.get("session_id")) != str(session_id):
                continue
            owner = str(record.get("freelancer_email") or "").strip().lower()
            if owner and owner != wanted:
                continue
            if owner == wanted:
                continue
            record["freelancer_email"] = email
            record["updated_at"] = stamp
            count += 1
        return count

    async def set_session_email(self, session_id: str, email: str) -> None:
        self._session_emails[str(session_id)] = email

    async def clear_session_email(self, session_id: str) -> None:
        self._session_emails.pop(str(session_id), None)

    async def email_for_session(self, session_id: str) -> str | None:
        stored = self._session_emails.get(str(session_id))
        if stored:
            return stored
        candidates = [
            record
            for record in self._records.values()
            if str(record.get("session_id")) == str(session_id) and record.get("freelancer_email")
        ]
        candidates.sort(key=lambda item: str(item.get("updated_at") or ""), reverse=True)
        return candidates[0]["freelancer_email"] if candidates else None

    async def attach_name(self, session_id: str, name: str) -> int:
        self._names[str(session_id)] = name
        count = 0
        stamp = iso(utcnow())
        for record in self._records.values():
            if str(record.get("session_id")) == str(session_id):
                record["freelancer_name"] = name
                record["updated_at"] = stamp
                count += 1
        return count

    async def name_for_session(self, session_id: str) -> str | None:
        stored = self._names.get(str(session_id))
        if stored:
            return stored
        candidates = [
            record
            for record in self._records.values()
            if str(record.get("session_id")) == str(session_id) and record.get("freelancer_name")
        ]
        candidates.sort(key=lambda item: str(item.get("updated_at") or ""), reverse=True)
        return candidates[0]["freelancer_name"] if candidates else None

    async def name_for_email(self, email: str) -> str | None:
        return self._accounts.get(str(email).lower())

    async def save_name_for_email(self, email: str, name: str) -> None:
        self._accounts[str(email).lower()] = name

    async def save_otp(
        self,
        email: str,
        code: str,
        expires_at: Any,
        last_sent: Any,
        attempts: int = 0,
    ) -> None:
        self._otps[str(email)] = {
            "email": str(email),
            "code": str(code),
            "expires_at": iso(_to_dt(expires_at)),
            "attempts": max(0, int(attempts or 0)),
            "last_sent": iso(_to_dt(last_sent)),
        }

    async def get_otp(self, email: str) -> dict[str, Any] | None:
        entry = self._otps.get(str(email))
        return deepcopy(entry) if entry else None

    async def clear_otp(self, email: str) -> None:
        self._otps.pop(str(email), None)

    async def record_analysis_event(self, event: dict[str, Any]) -> None:
        self._events.insert(0, deepcopy(event))
        del self._events[5000:]

    async def list_analysis_events(self, limit: int = 5000) -> list[dict[str, Any]]:
        return deepcopy(self._events[:limit])

    async def count_projects(self) -> int:
        return len(self._records)


class PostgresRepository:
    """Neon/PostgreSQL via asyncpg. JSONB is used for the whole brief state."""

    kind = "postgres"

    def __init__(self, dsn: str) -> None:
        self.dsn = dsn
        self.pool: Any = None

    async def connect(self) -> None:
        if asyncpg is None:
            raise RuntimeError(
                "asyncpg is not installed. Run `pip install asyncpg` or omit DATABASE_URL "
                "to use the in-memory demo store."
            )

        parts = urlsplit(self.dsn)
        query = parse_qs(parts.query)
        sslmode = (query.get("sslmode") or [None])[0]
        clean_dsn = urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))
        host = parts.hostname or ""

        kwargs: dict[str, Any] = {}
        if sslmode == "disable":
            kwargs["ssl"] = False
        elif sslmode in {"prefer", "require", "verify-ca", "verify-full"}:
            kwargs["ssl"] = "require"
        elif host not in {"localhost", "127.0.0.1", "::1", ""}:
            # Neon requires TLS; most hosted PG providers do too.
            kwargs["ssl"] = "require"

        self.pool = await asyncpg.create_pool(
            dsn=clean_dsn,
                            # Serverless: every concurrent Vercel instance keeps its own pool,
                # so a small ceiling is what keeps Neon under its connection limit.
                min_size=1,
                max_size=3,
            command_timeout=30,
            **kwargs,
        )
        logger.info("Connected to PostgreSQL at %s", host or "local host")

    async def close(self) -> None:
        if self.pool is not None:
            await self.pool.close()
            self.pool = None

    async def init_schema(self) -> None:
        if self.pool is None:
            raise RuntimeError("PostgreSQL pool is not connected.")
        schema = SCHEMA_PATH.read_text(encoding="utf-8")
        async with self.pool.acquire() as connection:
            await connection.execute(schema)

    @staticmethod
    def _row_to_record(row: Any) -> dict[str, Any]:
        record = dict(row)
        for key in ("id", "session_id", "client_token"):
            if record.get(key) is not None:
                record[key] = str(record[key])
        state = record.get("brief_state")
        if isinstance(state, str):
            try:
                record["brief_state"] = json.loads(state)
            except json.JSONDecodeError:
                record["brief_state"] = {}
        elif state is None:
            record["brief_state"] = {}
        for key in ("client_submitted_at", "created_at", "updated_at"):
            record[key] = iso(record.get(key))
        return record

    async def list_for_session(self, session_id: str) -> list[dict[str, Any]]:
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                "SELECT * FROM projects WHERE session_id = $1 ORDER BY updated_at DESC",
                UUID(session_id),
            )
        return [self._row_to_record(row) for row in rows]

    async def list_for_workspace(
        self, session_id: str, email: str | None = None
    ) -> list[dict[str, Any]]:
        """This session's briefs plus every brief already owned by the email."""
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                """
                SELECT * FROM projects
                WHERE session_id = $1
                   OR lower(freelancer_email) = lower($2)
                ORDER BY updated_at DESC
                """,
                UUID(session_id),
                email,
            )
        return [self._row_to_record(row) for row in rows]

    async def get(self, project_id: str) -> dict[str, Any] | None:
        async with self.pool.acquire() as connection:
            row = await connection.fetchrow(
                "SELECT * FROM projects WHERE id = $1", UUID(project_id)
            )
        return self._row_to_record(row) if row else None

    async def get_by_token(self, token: str) -> dict[str, Any] | None:
        async with self.pool.acquire() as connection:
            row = await connection.fetchrow(
                "SELECT * FROM projects WHERE client_token = $1", UUID(token)
            )
        return self._row_to_record(row) if row else None

    async def create(self, record: dict[str, Any]) -> dict[str, Any]:
        async with self.pool.acquire() as connection:
            await connection.execute(
                """
                INSERT INTO projects (
                    id, session_id, freelancer_email, title, client_name, status,
                    client_token, brief_text, health_score, brief_state,
                    client_submitted_at, created_at, updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, $8, $9, $10::jsonb,
                    $11::timestamptz, $12::timestamptz, $13::timestamptz
                )
                """,
                UUID(str(record["id"])),
                UUID(str(record["session_id"])),
                record.get("freelancer_email"),
                record.get("title") or "Untitled brief",
                record.get("client_name") or "Unnamed client",
                record.get("status") or "drafting",
                UUID(str(record["client_token"])),
                record.get("brief_text") or "",
                record.get("health_score"),
                json.dumps(record.get("brief_state") or {}),
                _to_dt(record.get("client_submitted_at")),
                _to_dt(record.get("created_at")) or utcnow(),
                _to_dt(record.get("updated_at")) or utcnow(),
            )
        created = await self.get(str(record["id"]))
        if created is None:
            raise RuntimeError("Project insert succeeded but the row could not be read back.")
        return created

    async def update(self, project_id: str, fields: dict[str, Any]) -> dict[str, Any] | None:
        allowed = {
            "title",
            "client_name",
            "status",
            "brief_text",
            "freelancer_email",
            "health_score",
            "brief_state",
            "client_submitted_at",
        }
        updates = {key: value for key, value in fields.items() if key in allowed}
        if not updates:
            return await self.get(project_id)

        sets: list[str] = []
        values: list[Any] = []
        for index, (key, value) in enumerate(updates.items(), start=1):
            if key == "brief_state":
                sets.append(f"brief_state = ${index}::jsonb")
                values.append(json.dumps(value or {}))
            elif key == "client_submitted_at":
                sets.append(f"client_submitted_at = ${index}::timestamptz")
                values.append(_to_dt(value))
            else:
                sets.append(f"{key} = ${index}")
                values.append(value)
        sets.append("updated_at = now()")

        query = (
            f"UPDATE projects SET {', '.join(sets)} "
            f"WHERE id = ${len(values) + 1} RETURNING *"
        )
        async with self.pool.acquire() as connection:
            row = await connection.fetchrow(query, *values, UUID(project_id))
        return self._row_to_record(row) if row else None

    async def delete(self, project_id: str) -> bool:
        async with self.pool.acquire() as connection:
            result = await connection.execute(
                "DELETE FROM projects WHERE id = $1", UUID(project_id)
            )
        return str(result).startswith("DELETE 1")

    async def attach_email(self, session_id: str, email: str) -> int:
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                """
                UPDATE projects
                SET freelancer_email = $1, updated_at = now()
                WHERE session_id = $2
                RETURNING id
                """,
                email,
                UUID(session_id),
            )
        return len(rows)

    async def claim_email(self, session_id: str, email: str) -> int:
        """Idempotent, merge-safe claim.

        Rows already owned by another account are left untouched, and rows the
        account already owns are not rewritten, so claiming twice is harmless.
        """
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                """
                UPDATE projects
                   SET freelancer_email = $1, updated_at = now()
                 WHERE session_id = $2
                   AND (freelancer_email IS NULL OR lower(freelancer_email) = lower($1))
                   AND freelancer_email IS DISTINCT FROM $1
                RETURNING id
                """,
                email,
                UUID(session_id),
            )
        return len(rows)

    async def set_session_email(self, session_id: str, email: str) -> None:
        async with self.pool.acquire() as connection:
            await connection.execute(
                """
                INSERT INTO sessions (session_id, email, updated_at)
                VALUES ($1, $2, now())
                ON CONFLICT (session_id) DO UPDATE
                SET email = EXCLUDED.email, updated_at = now()
                """,
                UUID(session_id),
                email,
            )

    async def clear_session_email(self, session_id: str) -> None:
        async with self.pool.acquire() as connection:
            await connection.execute(
                "DELETE FROM sessions WHERE session_id = $1", UUID(session_id)
            )

    async def email_for_session(self, session_id: str) -> str | None:
        async with self.pool.acquire() as connection:
            stored = await connection.fetchval(
                "SELECT email FROM sessions WHERE session_id = $1",
                UUID(session_id),
            )
            if stored:
                return stored
            return await connection.fetchval(
                """
                SELECT freelancer_email FROM projects
                WHERE session_id = $1 AND freelancer_email IS NOT NULL
                ORDER BY updated_at DESC
                LIMIT 1
                """,
                UUID(session_id),
            )

    async def attach_name(self, session_id: str, name: str) -> int:
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                """
                UPDATE projects
                SET freelancer_name = $1, updated_at = now()
                WHERE session_id = $2
                RETURNING id
                """,
                name,
                UUID(session_id),
            )
        return len(rows)

    async def name_for_session(self, session_id: str) -> str | None:
        async with self.pool.acquire() as connection:
            return await connection.fetchval(
                """
                SELECT freelancer_name FROM projects
                WHERE session_id = $1 AND freelancer_name IS NOT NULL
                ORDER BY updated_at DESC
                LIMIT 1
                """,
                UUID(session_id),
            )

    async def name_for_email(self, email: str) -> str | None:
        async with self.pool.acquire() as connection:
            return await connection.fetchval(
                "SELECT name FROM accounts WHERE email = $1",
                email,
            )

    async def save_name_for_email(self, email: str, name: str) -> None:
        async with self.pool.acquire() as connection:
            await connection.execute(
                """
                INSERT INTO accounts (email, name, updated_at)
                VALUES ($1, $2, now())
                ON CONFLICT (email) DO UPDATE
                SET name = EXCLUDED.name, updated_at = now()
                """,
                email,
                name,
            )

    async def save_otp(
        self,
        email: str,
        code: str,
        expires_at: Any,
        last_sent: Any,
        attempts: int = 0,
    ) -> None:
        async with self.pool.acquire() as connection:
            await connection.execute(
                """
                INSERT INTO otp_codes (email, code, expires_at, attempts, last_sent)
                VALUES ($1, $2, $3::timestamptz, $4, $5::timestamptz)
                ON CONFLICT (email) DO UPDATE
                SET code = EXCLUDED.code,
                    expires_at = EXCLUDED.expires_at,
                    attempts = EXCLUDED.attempts,
                    last_sent = EXCLUDED.last_sent
                """,
                str(email),
                str(code),
                _to_dt(expires_at) or utcnow(),
                max(0, int(attempts or 0)),
                _to_dt(last_sent) or utcnow(),
            )

    async def get_otp(self, email: str) -> dict[str, Any] | None:
        async with self.pool.acquire() as connection:
            row = await connection.fetchrow(
                """
                SELECT email, code, expires_at, attempts, last_sent
                FROM otp_codes
                WHERE email = $1
                """,
                str(email),
            )
        if not row:
            return None
        entry = dict(row)
        entry["expires_at"] = iso(entry.get("expires_at"))
        entry["last_sent"] = iso(entry.get("last_sent"))
        return entry

    async def clear_otp(self, email: str) -> None:
        async with self.pool.acquire() as connection:
            await connection.execute("DELETE FROM otp_codes WHERE email = $1", str(email))

    async def record_analysis_event(self, event: dict[str, Any]) -> None:
        async with self.pool.acquire() as connection:
            await connection.execute(
                """
                INSERT INTO analysis_events (
                    engine, model, latency_ms, validation_failed, repaired, brief_words, created_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
                """,
                event.get("engine") or "unknown",
                event.get("model"),
                int(event.get("latency_ms") or 0),
                bool(event.get("validation_failed")),
                bool(event.get("repaired")),
                int(event.get("brief_words") or 0),
                _to_dt(event.get("created_at")) or utcnow(),
            )

    async def list_analysis_events(self, limit: int = 5000) -> list[dict[str, Any]]:
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                """
                SELECT created_at, engine, model, latency_ms, validation_failed, repaired, brief_words
                FROM analysis_events
                ORDER BY created_at DESC
                LIMIT $1
                """,
                limit,
            )
        events = []
        for row in rows:
            event = dict(row)
            event["created_at"] = iso(event.get("created_at"))
            events.append(event)
        return events

    async def count_projects(self) -> int:
        async with self.pool.acquire() as connection:
            return int(await connection.fetchval("SELECT count(*) FROM projects") or 0)


async def build_repository(
    database_url: str | None,
    *,
    init_schema: bool = True,
    strict: bool = False,
) -> Any:
    if database_url:
        postgres = PostgresRepository(database_url)
        try:
            await postgres.connect()
            if init_schema:
                await postgres.init_schema()
            return postgres
        except Exception as exc:  # noqa: BLE001 - demo resilience is intentional
            await postgres.close()
            if strict:
                # Production must never quietly swap in the in-memory store: every
                # request would answer 200 while writing to a dict nobody can read.
                logger.error("PostgreSQL is required in production: %s", exc)
                raise
            logger.error(
                "Neon/PostgreSQL connection failed (%s). Falling back to the in-memory demo "
                "store. Data will not persist across restarts.",
                exc,
            )

    logger.warning("Using the in-memory repository. Set DATABASE_URL to persist to Neon.")
    memory = MemoryRepository()
    await memory.connect()
    return memory
