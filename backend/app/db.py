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

    async def email_for_session(self, session_id: str) -> str | None:
        candidates = [
            record
            for record in self._records.values()
            if str(record.get("session_id")) == str(session_id) and record.get("freelancer_email")
        ]
        candidates.sort(key=lambda item: str(item.get("updated_at") or ""), reverse=True)
        return candidates[0]["freelancer_email"] if candidates else None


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
            min_size=1,
            max_size=8,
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

    async def email_for_session(self, session_id: str) -> str | None:
        async with self.pool.acquire() as connection:
            return await connection.fetchval(
                """
                SELECT freelancer_email FROM projects
                WHERE session_id = $1 AND freelancer_email IS NOT NULL
                ORDER BY updated_at DESC
                LIMIT 1
                """,
                UUID(session_id),
            )


async def build_repository(database_url: str | None) -> Any:
    if database_url:
        postgres = PostgresRepository(database_url)
        try:
            await postgres.connect()
            await postgres.init_schema()
            return postgres
        except Exception as exc:  # noqa: BLE001 - demo resilience is intentional
            logger.error(
                "Neon/PostgreSQL connection failed (%s). Falling back to the in-memory demo "
                "store. Data will not persist across restarts.",
                exc,
            )
            await postgres.close()

    logger.warning("Using the in-memory repository. Set DATABASE_URL to persist to Neon.")
    memory = MemoryRepository()
    await memory.connect()
    return memory
