-- BriefReady · Neon PostgreSQL schema
-- One table, JSONB state, zero migrations during the sprint.

CREATE TABLE IF NOT EXISTS projects (
    id                  UUID PRIMARY KEY,
    session_id          UUID NOT NULL,
    freelancer_email    TEXT,
    freelancer_name     TEXT,
    title               TEXT NOT NULL DEFAULT 'Untitled brief',
    client_name         TEXT NOT NULL DEFAULT 'Unnamed client',
    status              TEXT NOT NULL DEFAULT 'drafting',
    client_token        UUID NOT NULL UNIQUE,
    brief_text          TEXT NOT NULL DEFAULT '',
    health_score        INTEGER,
    brief_state         JSONB NOT NULL DEFAULT '{}'::jsonb,
    client_submitted_at TIMESTAMPTZ,
    last_opened_at      TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent upgrade for sessions created before display names existed.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS freelancer_name TEXT;

-- Idempotent upgrade for briefs created before "recently opened" sync existed.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS last_opened_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_projects_session ON projects (session_id);
CREATE INDEX IF NOT EXISTS idx_projects_token ON projects (client_token);
CREATE INDEX IF NOT EXISTS idx_projects_email ON projects (freelancer_email);

-- A claimed session keeps its email even before (or without) a project.
CREATE TABLE IF NOT EXISTS sessions (
    session_id          UUID PRIMARY KEY,
    email               TEXT NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Display names survive even before a workspace owns its first brief.
CREATE TABLE IF NOT EXISTS accounts (
    email               TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Analysis telemetry. Public-safe aggregates are exposed on /api/telemetry.
CREATE TABLE IF NOT EXISTS analysis_events (
    id                  BIGSERIAL PRIMARY KEY,
    engine              TEXT NOT NULL DEFAULT 'unknown',
    model               TEXT,
    latency_ms          INTEGER NOT NULL DEFAULT 0,
    validation_failed   BOOLEAN NOT NULL DEFAULT FALSE,
    repaired            BOOLEAN NOT NULL DEFAULT FALSE,
    brief_words         INTEGER NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analysis_events_created ON analysis_events (created_at DESC);

-- One row per email awaiting verification. Serverless instances share no memory,
-- so the code, its expiry and the attempt counter must survive in Postgres.
CREATE TABLE IF NOT EXISTS otp_codes (
    email       TEXT PRIMARY KEY,
    code        TEXT NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0,
    last_sent   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_otp_codes_expires ON otp_codes (expires_at);

-- ── Client negotiation turns ─────────────────────────────────────────────────
-- One row per exchange. Client replies live here, never inside projects.brief_text:
-- the original brief stays immutable and every refresh hydrates from these rows.
CREATE TABLE IF NOT EXISTS negotiation_turns (
    id                  BIGSERIAL PRIMARY KEY,
    brief_id            UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    turn_number         INTEGER NOT NULL,
    actor               TEXT NOT NULL,
    payload_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
    note                TEXT,
    score_before        INTEGER,
    score_after         INTEGER,
    score_delta         INTEGER,
    delta_items_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_negotiation_turns_brief
    ON negotiation_turns (brief_id, turn_number);

-- ── Statement of Work snapshots ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sow_snapshots (
    id                      BIGSERIAL PRIMARY KEY,
    brief_id                UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    owner_id                TEXT NOT NULL,
    version                 INTEGER NOT NULL,
    scope_health_score      INTEGER,
    forced_override         BOOLEAN NOT NULL DEFAULT FALSE,
    unresolved_risks_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
    markdown_content        TEXT NOT NULL,
    content_hash            TEXT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sow_snapshots_brief
    ON sow_snapshots (brief_id, version DESC);

-- ── pgvector historical risk memory ──────────────────────────────────────────
-- pgvector is unavailable on some local installs and on un-entitled Neon plans.
-- Both blocks are guarded, so the rest of the schema still applies and risk
-- memory simply reports itself unavailable.
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pgvector is not available: %', SQLERRM;
END
$$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
        EXECUTE $ddl$
            CREATE TABLE IF NOT EXISTS brief_embeddings (
                brief_id        UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
                owner_id        TEXT NOT NULL,
                embedding       vector(768) NOT NULL,
                outcome_status  TEXT NOT NULL DEFAULT 'open',
                risk_score      INTEGER,
                risk_pillars    JSONB NOT NULL DEFAULT '{}'::jsonb,
                brief_title     TEXT,
                updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
            )
        $ddl$;
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_brief_embeddings_owner ON brief_embeddings (owner_id)';
    ELSE
        RAISE NOTICE 'Skipping brief_embeddings: pgvector is not installed.';
    END IF;
END
$$;
