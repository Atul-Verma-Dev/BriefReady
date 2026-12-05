-- BriefReady · Neon PostgreSQL schema
-- One table, JSONB state, zero migrations during the sprint.

CREATE TABLE IF NOT EXISTS projects (
    id                  UUID PRIMARY KEY,
    session_id          UUID NOT NULL,
    freelancer_email    TEXT,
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

CREATE INDEX IF NOT EXISTS idx_projects_session ON projects (session_id);
CREATE INDEX IF NOT EXISTS idx_projects_token ON projects (client_token);
CREATE INDEX IF NOT EXISTS idx_projects_email ON projects (freelancer_email);
