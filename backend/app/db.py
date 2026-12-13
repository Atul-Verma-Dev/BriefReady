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


def _cosine(left: list[float], right: list[float]) -> float:
    """Cosine similarity for the in-memory repository (pgvector does this in SQL)."""
    if not left or not right or len(left) != len(right):
        return 0.0
    dot = sum(a * b for a, b in zip(left, right))
    left_norm = sum(a * a for a in left) ** 0.5
    right_norm = sum(b * b for b in right) ** 0.5
    if not left_norm or not right_norm:
        return 0.0
    return dot / (left_norm * right_norm)


class MemoryRepository:
    """Perfect for demos and tests: identical contract, zero infrastructure."""

    kind = "memory"
    vectors_enabled = True

    def __init__(self) -> None:
        self._records: dict[str, dict[str, Any]] = {}
        self._events: list[dict[str, Any]] = []
        self._names: dict[str, str] = {}
        self._accounts: dict[str, str] = {}
        self._session_emails: dict[str, str] = {}
        self._otps: dict[str, dict[str, Any]] = {}
        self._turns: dict[str, list[dict[str, Any]]] = {}
        self._sows: dict[str, list[dict[str, Any]]] = {}
        self._embeddings: dict[str, dict[str, Any]] = {}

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

    async def touch_opened(self, project_id: str) -> dict[str, Any] | None:
        """Mark a brief as opened. Only this field changes, never updated_at."""
        record = self._records.get(str(project_id))
        if record is None:
            return None
        stamp = iso(utcnow())
        record["last_opened_at"] = stamp
        return {"id": str(project_id), "last_opened_at": stamp}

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

    # ── Negotiation turns ────────────────────────────────────────────────────

    async def list_turns(self, brief_id: str) -> list[dict[str, Any]]:
        rows = self._turns.get(str(brief_id), [])
        return deepcopy(sorted(rows, key=lambda row: int(row.get("turn_number") or 0)))

    async def add_turn(self, brief_id: str, turn: dict[str, Any]) -> dict[str, Any]:
        rows = self._turns.setdefault(str(brief_id), [])
        number = max((int(row.get("turn_number") or 0) for row in rows), default=0) + 1
        row = {
            "id": len(rows) + 1,
            "brief_id": str(brief_id),
            "turn_number": number,
            "actor": str(turn.get("actor") or "client"),
            "payload_json": deepcopy(turn.get("payload_json") or {}),
            "note": turn.get("note"),
            "score_before": turn.get("score_before"),
            "score_after": turn.get("score_after"),
            "score_delta": turn.get("score_delta"),
            "delta_items_json": deepcopy(turn.get("delta_items_json") or {}),
            "created_at": iso(utcnow()),
        }
        rows.append(row)
        return deepcopy(row)

    # ── Statement of Work snapshots ──────────────────────────────────────────

    async def save_sow(self, snapshot: dict[str, Any]) -> dict[str, Any]:
        rows = self._sows.setdefault(str(snapshot["brief_id"]), [])
        row = {**deepcopy(snapshot), "id": len(rows) + 1, "created_at": iso(utcnow())}
        row.setdefault("unresolved_risks", [])
        rows.append(row)
        return deepcopy(row)

    async def latest_sow(self, brief_id: str) -> dict[str, Any] | None:
        rows = self._sows.get(str(brief_id), [])
        if not rows:
            return None
        latest = max(rows, key=lambda row: (int(row.get("version") or 0), int(row.get("id") or 0)))
        return deepcopy(latest)

    # ── Vector risk memory ───────────────────────────────────────────────────

    async def upsert_embedding(self, entry: dict[str, Any]) -> None:
        self._embeddings[str(entry["brief_id"])] = {
            **deepcopy(entry),
            "updated_at": iso(utcnow()),
        }

    async def has_embedding(self, brief_id: str) -> bool:
        return str(brief_id) in self._embeddings

    async def reassign_embeddings(self, old_owner: str, new_owner: str) -> int:
        """A claimed workspace keeps its history: move rows to the verified email."""
        count = 0
        for entry in self._embeddings.values():
            if str(entry.get("owner_id")) == str(old_owner):
                entry["owner_id"] = str(new_owner)
                count += 1
        return count

    async def similar_briefs(
        self,
        owner_id: str,
        brief_id: str,
        limit: int = 3,
        min_similarity: float = 0.70,
    ) -> list[dict[str, Any]]:
        base = self._embeddings.get(str(brief_id))
        if not base:
            return []
        rows: list[dict[str, Any]] = []
        for key, entry in self._embeddings.items():
            if key == str(brief_id) or str(entry.get("owner_id")) != str(owner_id):
                continue
            similarity = _cosine(base.get("embedding") or [], entry.get("embedding") or [])
            if similarity < min_similarity:
                continue
            rows.append(
                {
                    "brief_id": key,
                    "brief_title": entry.get("brief_title"),
                    "outcome_status": entry.get("outcome_status"),
                    "risk_score": entry.get("risk_score"),
                    "risk_pillars": deepcopy(entry.get("risk_pillars") or {}),
                    "similarity": similarity,
                }
            )
        def priority(row: dict[str, Any]) -> int:
            # Declined and forced briefs are the most valuable lessons.
            if str(row.get("outcome_status")) in {"declined", "forced"}:
                return 0
            if int(row.get("risk_score") or 100) < 68:
                return 1
            return 2

        rows.sort(key=lambda row: (priority(row), -float(row.get("similarity") or 0.0)))
        return deepcopy(rows[:limit])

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
        self.vectors_enabled = True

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
            # Neon's -pooler endpoint runs PgBouncer in transaction mode. A cached
            # statement plan dies after an ALTER TABLE (InvalidCachedStatementError),
            # so asyncpg must use unnamed statements here.
            statement_cache_size=0,
            # Serverless: every concurrent Vercel instance keeps its own pool,
            # so a small ceiling is what keeps Neon under its connection limit.
            min_size=1,
            max_size=3,
            command_timeout=30,
            # A waking Neon instance needs 1-3s; 15s gives it room without hanging.
            timeout=15,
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
            try:
                self.vectors_enabled = bool(
                    await connection.fetchval(
                        "SELECT count(*) FROM pg_extension WHERE extname = 'vector'"
                    )
                )
            except Exception:  # noqa: BLE001 - never block startup on a capability check
                self.vectors_enabled = True
        if not self.vectors_enabled:
            logger.warning(
                "pgvector is not installed: historical risk memory is unavailable."
            )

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
        for key in ("client_submitted_at", "last_opened_at", "created_at", "updated_at"):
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
            # One parameterized query, explicit columns: no N+1 and no joins to
            # sow_snapshots or brief_embeddings during a dashboard listing.
            rows = await connection.fetch(
                """
                SELECT id, session_id, client_token, freelancer_email, title,
                       client_name, status, brief_text, health_score, brief_state,
                       client_submitted_at, last_opened_at, created_at, updated_at
                FROM projects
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
                    client_submitted_at, last_opened_at, created_at, updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, $8, $9, $10::jsonb,
                    $11::timestamptz, $12::timestamptz, $13::timestamptz, $14::timestamptz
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
                _to_dt(record.get("last_opened_at")),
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

    async def touch_opened(self, project_id: str) -> dict[str, Any] | None:
        """One fast parameterized update: no brief_state rewrite, no updated_at."""
        async with self.pool.acquire() as connection:
            stamp = await connection.fetchval(
                "UPDATE projects SET last_opened_at = now() WHERE id = $1 RETURNING last_opened_at",
                UUID(str(project_id)),
            )
        if stamp is None:
            return None
        return {"id": str(project_id), "last_opened_at": iso(stamp)}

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

    # ── Negotiation turns ────────────────────────────────────────────────────

    @staticmethod
    def _row_to_turn(row: Any) -> dict[str, Any]:
        data = dict(row)
        data["brief_id"] = str(data.get("brief_id"))
        for key in ("payload_json", "delta_items_json"):
            value = data.get(key)
            if isinstance(value, str):
                try:
                    data[key] = json.loads(value)
                except json.JSONDecodeError:
                    data[key] = {}
            elif value is None:
                data[key] = {}
        data["created_at"] = iso(data.get("created_at"))
        return data

    async def list_turns(self, brief_id: str) -> list[dict[str, Any]]:
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                """
                SELECT * FROM negotiation_turns
                WHERE brief_id = $1
                ORDER BY turn_number ASC, id ASC
                """,
                UUID(str(brief_id)),
            )
        return [self._row_to_turn(row) for row in rows]

    async def add_turn(self, brief_id: str, turn: dict[str, Any]) -> dict[str, Any]:
        async with self.pool.acquire() as connection:
            row = await connection.fetchrow(
                """
                INSERT INTO negotiation_turns (
                    brief_id, turn_number, actor, payload_json, note,
                    score_before, score_after, score_delta, delta_items_json
                ) VALUES (
                    $1,
                    (SELECT COALESCE(MAX(turn_number), 0) + 1
                       FROM negotiation_turns WHERE brief_id = $1),
                    $2, $3::jsonb, $4, $5, $6, $7, $8::jsonb
                )
                RETURNING *
                """,
                UUID(str(brief_id)),
                str(turn.get("actor") or "client"),
                json.dumps(turn.get("payload_json") or {}),
                turn.get("note"),
                turn.get("score_before"),
                turn.get("score_after"),
                turn.get("score_delta"),
                json.dumps(turn.get("delta_items_json") or {}),
            )
        if row is None:
            raise RuntimeError("The negotiation turn could not be stored.")
        return self._row_to_turn(row)

    # ── Statement of Work snapshots ──────────────────────────────────────────

    @staticmethod
    def _row_to_sow(row: Any) -> dict[str, Any]:
        data = dict(row)
        data["brief_id"] = str(data.get("brief_id"))
        risks = data.pop("unresolved_risks_json", []) or []
        if isinstance(risks, str):
            try:
                risks = json.loads(risks)
            except json.JSONDecodeError:
                risks = []
        data["unresolved_risks"] = risks
        data["markdown"] = data.pop("markdown_content", "")
        data["created_at"] = iso(data.get("created_at"))
        return data

    async def save_sow(self, snapshot: dict[str, Any]) -> dict[str, Any]:
        async with self.pool.acquire() as connection:
            row = await connection.fetchrow(
                """
                INSERT INTO sow_snapshots (
                    brief_id, owner_id, version, scope_health_score,
                    forced_override, unresolved_risks_json, markdown_content, content_hash
                ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
                RETURNING *
                """,
                UUID(str(snapshot["brief_id"])),
                str(snapshot["owner_id"]),
                int(snapshot["version"]),
                snapshot.get("scope_health_score"),
                bool(snapshot.get("forced_override")),
                json.dumps(snapshot.get("unresolved_risks") or []),
                str(snapshot["markdown"]),
                str(snapshot["content_hash"]),
            )
        if row is None:
            raise RuntimeError("The SOW snapshot could not be stored.")
        return self._row_to_sow(row)

    async def latest_sow(self, brief_id: str) -> dict[str, Any] | None:
        async with self.pool.acquire() as connection:
            row = await connection.fetchrow(
                """
                SELECT * FROM sow_snapshots
                WHERE brief_id = $1
                ORDER BY version DESC, id DESC
                LIMIT 1
                """,
                UUID(str(brief_id)),
            )
        return self._row_to_sow(row) if row else None

    # ── Vector risk memory ───────────────────────────────────────────────────

    @staticmethod
    def _vector_literal(values: list[float]) -> str:
        return "[" + ",".join(f"{float(value):.8f}" for value in values) + "]"

    async def upsert_embedding(self, entry: dict[str, Any]) -> None:
        async with self.pool.acquire() as connection:
            await connection.execute(
                """
                INSERT INTO brief_embeddings (
                    brief_id, owner_id, embedding, outcome_status,
                    risk_score, risk_pillars, brief_title, updated_at
                ) VALUES ($1, $2, $3::vector, $4, $5, $6::jsonb, $7, now())
                ON CONFLICT (brief_id) DO UPDATE SET
                    owner_id = EXCLUDED.owner_id,
                    embedding = EXCLUDED.embedding,
                    outcome_status = EXCLUDED.outcome_status,
                    risk_score = EXCLUDED.risk_score,
                    risk_pillars = EXCLUDED.risk_pillars,
                    brief_title = EXCLUDED.brief_title,
                    updated_at = now()
                """,
                UUID(str(entry["brief_id"])),
                str(entry["owner_id"]),
                self._vector_literal(entry["embedding"]),
                str(entry.get("outcome_status") or "open"),
                entry.get("risk_score"),
                json.dumps(entry.get("risk_pillars") or {}),
                entry.get("brief_title"),
            )

    async def has_embedding(self, brief_id: str) -> bool:
        async with self.pool.acquire() as connection:
            found = await connection.fetchval(
                "SELECT 1 FROM brief_embeddings WHERE brief_id = $1",
                UUID(str(brief_id)),
            )
        return bool(found)

    async def reassign_embeddings(self, old_owner: str, new_owner: str) -> int:
        """A claimed workspace keeps its history: move rows to the verified email."""
        async with self.pool.acquire() as connection:
            result = await connection.execute(
                """
                UPDATE brief_embeddings
                   SET owner_id = $2, updated_at = now()
                 WHERE owner_id = $1
                """,
                str(old_owner),
                str(new_owner),
            )
        try:
            return int(str(result).split()[-1])
        except (ValueError, IndexError):
            return 0

    async def similar_briefs(
        self,
        owner_id: str,
        brief_id: str,
        limit: int = 3,
        min_similarity: float = 0.70,
    ) -> list[dict[str, Any]]:
        async with self.pool.acquire() as connection:
            rows = await connection.fetch(
                """
                SELECT b.brief_id, b.brief_title, b.outcome_status, b.risk_score,
                       b.risk_pillars, (1 - (b.embedding <=> e.embedding)) AS similarity
                FROM brief_embeddings b
                JOIN brief_embeddings e ON e.brief_id = $1
                WHERE b.owner_id = $2
                  AND b.brief_id <> $1
                  AND (1 - (b.embedding <=> e.embedding)) >= $3
                ORDER BY (
                    CASE
                        WHEN b.outcome_status IN ('declined', 'forced') THEN 0
                        WHEN COALESCE(b.risk_score, 100) < 68 THEN 1
                        ELSE 2
                    END
                ) ASC, (b.embedding <=> e.embedding) ASC
                LIMIT $4
                """,
                UUID(str(brief_id)),
                str(owner_id),
                float(min_similarity),
                int(limit),
            )
        results: list[dict[str, Any]] = []
        for row in rows:
            data = dict(row)
            pillars = data.get("risk_pillars")
            if isinstance(pillars, str):
                try:
                    pillars = json.loads(pillars)
                except json.JSONDecodeError:
                    pillars = {}
            data["risk_pillars"] = pillars or {}
            data["brief_id"] = str(data.get("brief_id"))
            results.append(data)
        return results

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
