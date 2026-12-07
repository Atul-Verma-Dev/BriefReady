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
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent upgrade for sessions created before display names existed.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS freelancer_name TEXT;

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
