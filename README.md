# BriefReady

**The brief is the contract. Interrogate it before you sign it.**

BriefReady is a risk-mitigation CRM for freelancers and small agencies. It reads a vague client request, extracts the commercial variables the client never named, prices the ambiguity, and turns the gaps into a no-login Q&A link the client can answer in two minutes. The scope that comes back is defensible — and it is written down.

**Live:** [https://brief-ready-phi.vercel.app](https://brief-ready-phi.vercel.app)

---

## Live Deployment

Two decoupled Vercel projects, one product:

| Layer | Project | Runtime | Config |
| --- | --- | --- | --- |
| Frontend | `frontend/` | Vite SPA, static edge delivery | `framework: vite`, `npm run build` → `dist`, SPA catch-all rewrite so `/q/:token` resolves on refresh |
| Backend | `backend/` | FastAPI as a Python serverless function | `framework: fastapi`, region `sin1`, `maxDuration: 60` |

The SPA is origin-independent: `VITE_API_URL` points it at the API origin, and the API answers cross-origin through an explicit `CORS_ORIGINS` allowlist with credentials enabled. There is no rewrite proxy and no shared process — which is exactly why the session is a UUID the client carries, not server memory.

| Endpoint | Purpose |
| --- | --- |
| `https://brief-ready-phi.vercel.app` | Production workspace |
| `https://brief-ready-phi.vercel.app/system-status` | Live telemetry ledger |
| `https://brief-ready-theta.vercel.app/api/health` | API readiness probe |
| `https://brief-ready-theta.vercel.app/api/docs` | OpenAPI console |

> `VITE_*` values are baked in at build time. Change one and the frontend must be rebuilt, not just redeployed.

---

## The Problem

Freelance projects rarely die from bad craft. They die from briefs that were never a brief:

- **"ASAP"** instead of a launch date, so every slip is your overtime.
- **"Flexible budget"** instead of a number, so the ceiling is whatever the client feels that week.
- **"A few tweaks after launch"** instead of a revision cap, so the project has no end state.
- **"We'll know it when we see it"** instead of acceptance criteria, so sign-off is a mood.

A freelancer reads that message, feels the risk, and replies anyway — because replying is how you win work. The ambiguity is absorbed silently into an estimate, and it is paid for at delivery time, out of margin.

Generic AI writers make this worse. Ask one to "summarise this brief" and it produces a confident paragraph that launders the missing budget into prose. It answers the question; it never asks one.

## The Solution

BriefReady does the opposite: it treats the brief as evidence and the missing pieces as the deliverable.

1. **Ingest** — paste the real message (email, Slack thread, voice-note transcript).
2. **Flag locally** — a zero-request regex pass across 16 rules highlights toxic language (`ASAP`, `simple clone`, `exposure + a small fee`) before anything leaves the browser.
3. **Extract** — a three-tier router forces the model into a strict Pydantic schema: `confirmed`, `unclear`, `missing`, `risk_flags`, and a blunt signability `verdict`. Every gap carries an impact tier, and the tier drives a weighted Scope Health score computed on the server.
4. **Ask** — one magic link (`/q/:token`), no login, no account. The client answers the exact questions that are blocking sign-off.
5. **Merge** — answers fold back into the brief text, questions become confirmed scope, and the score is recomputed and persisted.
6. **Claim** — an emailed one-time code permanently links the anonymous workspace to an account, so nothing created before signup is lost.

The output is not a summary. It is a list of decisions the client has to make before you can price the work.

---

## Core Architecture

```mermaid
flowchart LR
    A[React + Vite SPA<br/>Vercel static] -->|VITE_API_URL · CORS| B[FastAPI<br/>Vercel · sin1 · 60s]
    B --> C{Brief length}
    C -->|≤ 18k chars| D[Groq<br/>openai/gpt-oss-20b<br/>5s hard timeout]
    C -->|> 18k chars| E[Gemini<br/>gemini-3.5-flash-lite]
    D -->|timeout / 429 / retired id / schema fail| E
    E -->|unavailable / schema fail| F[Deterministic rules<br/>briefready-rules-v1]
    D --> G[Pydantic AIExtraction]
    E --> G
    F --> G
    G --> H[(Neon PostgreSQL<br/>5 tables · brief_state JSONB)]
    B --> I[Brevo OTP<br/>otp_codes table]
    A --> J[Public Q&A portal<br/>/q/:token]
    J --> B
```

### Backend — FastAPI

A single stateless ASGI app (`backend/app/main.py`) deployed as a Vercel Python function (`maxDuration: 60`, region `sin1`). Routers split cleanly into `auth`, `projects`, and `public` (the client portal), with the repository layer abstracted behind `build_repository()` so the same code runs against Neon in production and an in-memory store for local demos and judging.

Every request that mutates a brief passes through Pydantic first. `AIExtraction` is the contract: `summary`, 1–6 `confirmed` items, up to 5 `unclear` and 6 `missing` questions (each with `label`, `question`, `why`, `severity`), up to 6 `risk_flags`, and a `verdict`. A model that hallucinates a shape is rejected at the boundary, repaired once with the validation error fed back, and never reaches React.

Brief payloads are accepted up to 500,000 characters (`ProjectCreate`, `AnalyzeRequest`), but the prompt sent to either provider is bounded to the first 12,000 characters. Long documents are stored whole; the extraction reads the opening, where the commercial terms live. That bound is deliberate — it keeps latency and token spend predictable instead of letting one paste exhaust the minute.

### The Three-Tier Extraction Pipeline

The interesting engineering is in `backend/app/ai.py`, and the first tier exists because Groq's free tier is **8,000 tokens per minute, and TPM bills prompt plus completion**.

The router computes its own budget at import time instead of guessing:

```
SYSTEM_PROMPT ................ 5,930 chars ≈ 1,483 tokens
static user wrapper .............    33 chars ≈     9 tokens
completion reserve (max_tokens) ............... 1,900 tokens
─────────────────────────────────────────────────────────────
brief budget = 8,000 − 1,491 − 1,900 = 4,609 tokens
             ≈ 18,436 chars → floored to 18,000
```

Any brief longer than that cannot fit in a single Groq minute, so it would burn the request and return `429` after the user has already waited. The router therefore **routes on capacity, not on failure**:

- **Tier 1 — Groq (`openai/gpt-oss-20b`).** Briefs ≤ 18,000 characters, `reasoning_effort: low`, `temperature: 0`, JSON mode, and a hard **5-second** `httpx.TimeoutException` budget. A timeout aborts the whole Groq pipeline immediately — it does not spend a second five seconds on the next candidate, because a stalled socket means the network path is the problem, not the model id.
- **Tier 2 — Google Gemini (`gemini-3.5-flash-lite`).** Receives everything over 18,000 characters directly, and receives every Groq failure: rate limit, retired model id, transport error, or a response that fails Pydantic after its repair pass. Same `SYSTEM_PROMPT`, same contract, `responseMimeType: application/json`, one repair attempt.
- **Tier 3 — `briefready-rules-v1`.** Both providers down or unavailable: a deterministic engine with 8 risk regexes, deliverable and feature detection, and currency/date/acceptance/revision parsing. The demo never dies, and the response is labelled with the engine that produced it.

Tier transitions are silent. A brief over the capacity ceiling does not produce an error, a banner, or a downgrade notice — capacity routing is an implementation detail, not a user problem.

Failover is honest about itself. Each response carries `engine`, `model`, `model_used`, `fallback`, `latency_ms`, and `validation_failures`, and every attempt is written to `analysis_events` — the telemetry table behind the public `/api/telemetry` endpoint. The UI badge reads `model_used` from the response; it is never hardcoded. `/system-status` filters its ledger against a shipped-model allowlist, so a stale telemetry row can never render as an inference engine.

### Risk scoring, not vibes

`severity` is the impact tier and it weights the score. The math lives in `backend/app/analysis.py` and runs on the server, once per extraction and again after every client answer:

```
missing:    critical −15 · high −8 · medium −4 · low −2
unclear:    half the missing penalty, minimum −1
risk_flags: −5 each
critical missing → score capped at 65
final score clamped to 10…100
```

- **critical** is reserved exclusively for contractual pillars — total price, final deadline, IP/usage rights. Never more than one.
- **high** covers missing functional boundaries (acceptance criteria, payment schedule, core deliverable).
- **medium** and **low** cover operational and cosmetic gaps.

A single critical gap caps the health score at 65. A brief that *discloses* its own open questions is scored higher than an equally detailed brief that hides them — because disclosure is a signable quality. The prompt explicitly forbids converting a client's own "Clarifications Required" list into findings, which is the failure mode that makes every AI scoping tool feel like a nag.

The score is not a decoration: it is stored on the row, returned with the project, and it gates acceptance.

### Frontend — React + Vite

- **Landing** (`/`) — the pitch, the risk engine explainer, the FAQ.
- **Dashboard** (`/dashboard`) — brief pipeline, portfolio health, activity feed.
- **Workspace** (`/workspace/:id`) — split-screen ingestion, live notebook, the extracted checklist, share/accept/decline actions.
- **Client portal** (`/q/:token`) — rendered **outside** `AuthProvider` entirely, so a magic link never touches a session, a modal, or a cookie.
- **System status** (`/system-status`) — engine and database state for judges and operators.

The split of responsibility is deliberate and worth stating plainly:

| Runs in the browser | Runs on the server |
| --- | --- |
| 16-rule regex risk lexicon (`lib/toxic.js`) | Scope Health scoring (`app/analysis.py`) |
| Highlighting, margin notes, instant feedback | Pydantic extraction + repair |
| Draft autosave, optimistic UI | Accept gating, ownership checks, telemetry |
| Clipboard copy (question, all questions, Q&A link) | Brevo OTP, session claim, JSONB persistence |

Session identity is a UUID cookie (`br_session`) dropped on first visit, mirrored to `localStorage` and sent as `X-Session-Id` — which is why a judge can parse a brief, generate a link, answer it in an incognito window, and *then* claim the workspace by OTP.

### Database — Neon PostgreSQL

One primary table, `projects`, with the entire brief state in a `brief_state` **JSONB** column. During a sprint this removes migrations from the critical path; the schema still enforces the invariants that matter (`client_token` uniqueness, session and token indexes). Five tables in total:

| Table | Purpose |
| --- | --- |
| `projects` | Brief text, status, health score, `brief_state` JSONB, client token |
| `sessions` | `session_id → email`, so a claimed session keeps its identity before it owns a brief |
| `accounts` | Display names, independent of workspace state |
| `analysis_events` | Per-attempt engine, model, latency, validation outcome |
| `otp_codes` | Code, expiry, attempt counter — serverless instances share no memory |
| `negotiation_turns` | One row per client or freelancer exchange, with score before/after and the delta items |
| `sow_snapshots` | Versioned Statement of Work Markdown, its SHA-256 scope lock, forced-override flag and unresolved risks |
| `brief_embeddings` | `pgvector(768)` embedding per brief plus outcome, score and risk pillars (created only when the extension exists) |

Two hardening details matter in a serverless runtime:

- **The pool is deliberately tiny.** `asyncpg.create_pool(min_size=1, max_size=3)` with a 30-second command timeout. Every concurrent Vercel instance keeps its own pool, so a small ceiling is what keeps Neon under its connection limit during a traffic spike.
- **TLS is not optional.** `sslmode` is parsed out of the DSN and stripped before `asyncpg` sees it; anything other than `disable` maps to `ssl="require"`, and any non-local host defaults to TLS.

### Serverless guards

`RUN_SCHEMA_INIT` applies `schema.sql` idempotently (`CREATE TABLE IF NOT EXISTS`) on cold start, so a fresh environment self-heals without a manual migration step.

`ENVIRONMENT=production` flips `build_repository(..., strict=True)`. In strict mode a failed database connection is **fatal**: the function refuses to start rather than quietly swapping in the in-memory store, where every request would answer `200` while writing to a dict nobody can read.

### Authentication — Brevo OTP with a safe switch

Codes are six digits generated with `secrets.randbelow`, stored in Postgres against the email, single-use, compared with `secrets.compare_digest`, and governed by three constants in `backend/app/otp.py`:

- **10-minute TTL** (`OTP_TTL_SECONDS = 600`).
- **5-attempt burn limit** (`MAX_ATTEMPTS`) — the fifth miss deletes the row, so no further guesses are accepted.
- **15-second resend cooldown** (`RESEND_COOLDOWN_SECONDS`), enforced server-side.

State lives in the repository, not a module dict, because Vercel may serve `verify-otp` from a different instance than `request-otp`. If Brevo delivery fails and `OTP_DEV_MODE` is off, the code is cleared rather than left behind for someone to guess at.

Two details worth calling out:

- **Wrong code is `400`, never `401`.** A mistyped digit is a validation error, not an authentication failure. Only a missing or malformed session can produce `401`, so no client-side interceptor is tempted to nuke a valid session.
- **Account switching is pre-flighted.** `POST /api/auth/verify-otp` accepts `claim: false`, which validates the code without touching the caller's session or consuming the code. The frontend verifies first, and only tears down the current workspace after a `200`. Previously a typo in someone else's email signed you out of your own account.

### Signability gates

Acceptance is a server decision, not a button state.

- `POST /api/projects/{id}/accept` returns **409** when any `missing` variable is still unresolved, or when Scope Health is below **68**.
- `?force=true` is the explicit "absorb the risk" path, and the workspace only sends it after a modal has named the unpriced variables.
- `PATCH /api/projects/{id}` with `status=accepted` enforces the same two gates without the override.
- A client portal for an accepted brief returns **409** on further answers — a signed scope is closed.
- Re-analysing an accepted brief returns **409**; an edit cannot silently reopen a signed scope.

### Staleness, not false cache hits

`brief_state.analyzed_text` stores the exact string an extraction came from. Re-analysing is a cache hit only when the submitted text still equals `analyzed_text` — never `brief_text`, which autosave has usually overwritten with an edited draft. A cache hit returns the original `latency_ms` and is flagged `is_cached`, so the telemetry average is not dragged down by repeat clicks.

### Telemetry, bounded

`/api/telemetry` is public, read-only, and deliberately narrow: the last 5,000 events, engine mix, latency, p95, validation-failure rate, a seven-day trend, and at most six model rows. No brief text, no client names, no emails. The trend is grouped by the browser's timezone offset (bounded to ±840 minutes) so "today" does not report as yesterday.

---

## Tech Stack

**Frontend**

- React 18.3 · React Router 6.28
- Vite 6.0 (`@vitejs/plugin-react`)
- Tailwind CSS 3.4 · PostCSS · Autoprefixer
- Framer Motion 11 (page and modal transitions)
- lucide-react (icon set)

**Backend**

- Python 3.12 (pinned `<3.13` so `asyncpg` always resolves a wheel on Vercel)
- FastAPI ≥ 0.115 · Uvicorn
- Pydantic v2 ≥ 2.9 (`EmailStr`, strict field validators, model validation at the AI boundary)
- httpx ≥ 0.27 (async clients with explicit timeouts for Groq, Gemini, Brevo)
- asyncpg ≥ 0.29 (connection pool, JSONB round-trips)
- python-dotenv

**Services**

- Vercel — frontend (Vite static) and backend (Python function, `sin1`, 60s)
- Neon PostgreSQL — serverless Postgres, JSONB state, pooled 1–3 connections
- Groq (`openai/gpt-oss-20b`) — primary inference
- Google Gemini (`gemini-3.5-flash-lite`) — capacity and failover pipeline
- Brevo — transactional OTP email

---

## Environment Variables

### Backend — `backend/.env` (and the Vercel project)

| Key | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Production: yes | Neon/Postgres DSN. Empty → in-memory repository (local demo only). `sslmode` is honoured and stripped before the pool is created. |
| `GROQ_API_KEY` | Production: yes | Primary inference key. Empty → Gemini, then the deterministic rules engine. |
| `GROQ_MODEL` | No | Groq model id. Default `openai/gpt-oss-20b`. |
| `GEMINI_API_KEY` | No | Second-tier key. `GOOGLE_API_KEY` is accepted as an alias. |
| `GEN_MODEL_FLASH` | No | Gemini model id. Default `gemini-3.5-flash-lite`. |
| `GEN_MODEL_EMBEDDING` | No | Gemini embedding model id for historical risk memory (e.g. `gemini-embedding-2`). Read dynamically; empty → risk memory reports `unavailable` and every flow still works. |
| `BREVO_API_KEY` | Production: yes | OTP delivery. Empty → mock channel returning `dev_code` when `OTP_DEV_MODE` is on. |
| `BREVO_SENDER_EMAIL` | No | Verified Brevo sender. Default `no-reply@briefready.app`. |
| `BREVO_SENDER_NAME` | No | Sender display name. Default `BriefReady`. |
| `OTP_DEV_MODE` | No | `true` returns the code to the client for local testing. Default `true`; set `false` in production. |
| `SEED_DEMO` | No | `true` seeds demo briefs at startup. Default `false`; demo data is opt-in via `POST /api/projects/demo`. |
| `RUN_SCHEMA_INIT` | No | `true` applies `schema.sql` on startup (idempotent). Leave on for a self-healing cold start, or set `false` after applying the schema once with `psql`. |
| `CORS_ORIGINS` | Production: yes | Comma-separated allowlist, exact origins, no trailing slash. Localhost on any port is always allowed by regex. |
| `ENVIRONMENT` | Production: yes | `development` or `production`. In production a failed DB connection is fatal instead of falling back to memory. |

### Frontend — `frontend/.env` (and the Vercel project)

| Key | Required | Description |
| --- | --- | --- |
| `VITE_API_URL` | Production: yes | API origin (e.g. `https://brief-ready-theta.vercel.app`). Empty in development; the Vite proxy forwards `/api` to `127.0.0.1:8000`. |
| `VITE_PUBLIC_APP_URL` | No | Public origin used to build client Q&A links. Empty → the current browser origin, which is correct on Vercel. |

> Never commit `.env`. Only `.env.example` belongs in the repository, and it contains keys with empty values — no secrets. On Vercel, paste values unquoted; the dashboard stores them literally.

---

## Local Setup

**Prerequisites:** Python 3.12, Node 18+, npm. A Neon database and provider keys are optional — BriefReady runs end-to-end without them.

### 1. Backend

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env               # then fill in what you have; blanks are fine
uvicorn app.main:app --reload --port 8000
```

The API is live at `http://127.0.0.1:8000`, with interactive docs at `http://127.0.0.1:8000/api/docs` and a readiness probe at `http://127.0.0.1:8000/api/health`.

With `DATABASE_URL` empty the in-memory repository is used and the log line confirms it:

```
BriefReady API ready · repository=memory · groq=local-fallback · otp=mock
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to port `8000`, so no CORS or URL configuration is needed in development.

### 3. First run (no keys, no database)

1. Paste a vague brief on `/dashboard` → **New brief** (or press **Try sample data** twice: the bank rotates).
2. Run the analysis. Without `GROQ_API_KEY`, the deterministic engine returns a fully typed extraction.
3. Open the workspace, click **Generate link**, and open `/q/:token` in an incognito window.
4. Reply in your own words. The sticky bar previews the score before you send, the reply is persisted in `negotiation_turns`, and it survives every refresh.
5. Back in the workspace, read the **Negotiation Diff**, open a follow-up round, and compile a **Statement of Work** (force it to see the explicit exclusions).
6. Claim the workspace with an email; with `OTP_DEV_MODE=true` the six-digit code is shown in the UI.

### 4. Tests

`pytest` is a development dependency and is deliberately absent from `requirements.txt` (the Vercel bundle stays lean).

```bash
cd backend
.venv/bin/pip install pytest
.venv/bin/python -m pytest tests -q
```

The suite runs with no database and no keys: it pins `DATABASE_URL`, `GROQ_API_KEY` and `GEMINI_API_KEY` to empty **before** importing the app, so `backend/.env` can never leak a live Neon DSN or a paid key into a test run.

### 5. Risk memory (optional)

Run once against Neon (or any Postgres with pgvector):

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

`RUN_SCHEMA_INIT=true` then creates `brief_embeddings` on the next start. Without pgvector, startup logs one warning and every feature except similarity search still works. Set `GEN_MODEL_EMBEDDING` to the embedding model your key can call.

### 6. Production deploy (two Vercel projects, no code changes)

1. **Backend project** — root directory `backend`. Set `DATABASE_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `ENVIRONMENT=production`, `OTP_DEV_MODE=false`, and `CORS_ORIGINS` to the exact frontend origin.
2. **Frontend project** — root directory `frontend`. Set `VITE_API_URL` to the backend origin. Optionally set `VITE_PUBLIC_APP_URL` to the frontend origin.
3. **Schema** — either leave `RUN_SCHEMA_INIT` at its default for an idempotent cold-start apply, or run `psql "$DATABASE_URL" -f backend/schema.sql` once and set `RUN_SCHEMA_INIT=false`.
4. **Verify** — `GET /api/health` should report `"database":"postgres"` and `"otp_mode":"brevo"`; an `OPTIONS` preflight from the frontend origin should echo that exact origin in `access-control-allow-origin`.

`backend/vercel.json` pins the FastAPI entrypoint, region, and function budget; `frontend/vercel.json` adds the SPA rewrite so `/q/:token` deep links resolve.

---

## Round 3 — Persistence, Contracts and Risk Memory

### Client replies that survive a refresh

Client answers are never written into `projects.brief_text`. Every exchange is a row in
`negotiation_turns` (`actor`, `turn_number`, `payload_json`, `score_before`, `score_after`,
`score_delta`, `delta_items_json`). `GET /api/projects/{id}` (and `/api/briefs/{id}`) returns the
ordered turns, so the Live Notebook rebuilds the formatted client-reply block after `F5` with **zero
LLM calls**. The original brief stays immutable.

### Multi-turn negotiation without an infinite loop

The client portal is one free-form textarea, not a rigid form. Two speeds keep it honest:

- **Preview** (`POST /api/qa/{token}/preview`) is deterministic: field-completion math, the 16 regex
  risk rules and a server-side Scope Health projection. No LLM, no database write.
- **Submit** (`POST /api/qa/{token}`) runs an **anchored delta review**: Groq → Gemini → rules. The
  model sees the original brief as read-only context, the locked items, the open items it may
  evaluate by id, and the client's new reply. It is forbidden from mining the brief for new
  questions. `scope_concessions` is uncapped in count but only accepted for explicit new scope or an
  explicit contradiction of a locked constraint.

Resolved items become confirmed answers and stay locked (monotonic closure). After a client turn the
server **pauses**: it never auto-sends a follow-up. Only the freelancer can open another round
(`POST /api/briefs/{id}/negotiation/counter`), and there is deliberately **no turn cap**.

### Deterministic Statement of Work

`sow_generator.py` is pure Python: no LLM, no PDF library, no network. It compiles the brief's JSONB
record plus the confirmed Q&A log into Markdown with a metadata block, overview, deliverables, scope
boundaries, timeline, budget, revision/acceptance terms, and the Q&A log. When `force=true` and
variables remain open, it injects **Assumed Risks & Explicit Exclusions** naming each item and its
severity. The SHA-256 is computed over the contract body, so identical inputs always produce an
identical hash. Export uses `window.print()` with a dedicated `@media print` stylesheet, which keeps
Unicode and currency symbols intact and adds nothing to the serverless bundle.

### pgvector historical risk memory

`brief_embeddings` stores a 768-dimension, L2-normalised Gemini embedding per brief. The model id is
read from `GEN_MODEL_EMBEDDING` at call time. Embeddings are written when a brief is analyzed, accepted,
force-accepted, declined or answered — never pre-seeded: a new account starts clean.

`GET /api/briefs/{id}/similar` runs a strictly owner-scoped cosine query
(`1 - (embedding <=> $1)`) and returns the top three matches at ≥ 0.70, prioritising declined, forced
and low-health briefs. Every embedding path is fail-open: a missing key, a rate limit or a 5-second
timeout logs cleanly and sets `memory_status` to `degraded` or `unavailable` without touching the core
flow. `CREATE EXTENSION IF NOT EXISTS vector` is wrapped in a guarded block, so a database without
pgvector still applies the rest of the schema.

## API Surface

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service, database, engine, and OTP channel state |
| `GET` | `/api/telemetry` | Public aggregates: engine mix, latency, validation failure rate |
| `POST` | `/api/auth/request-otp` | Send a six-digit code (15s cooldown per email) |
| `POST` | `/api/auth/verify-otp` | Validate a code; `claim: false` pre-flights without touching the session |
| `POST` | `/api/auth/signout` | Detach the identity, keep the briefs |
| `POST` | `/api/auth/name` | Save a display name (409 until claimed) |
| `GET` | `/api/auth/me` | Current session identity |
| `GET` | `/api/projects` | List the session's briefs plus every brief the email owns |
| `POST` | `/api/projects` | Create a brief |
| `POST` | `/api/projects/demo` | Load demo briefs into an empty workspace |
| `GET` `PATCH` `DELETE` | `/api/projects/{id}` | Read, edit, or delete a brief |
| `POST` | `/api/projects/{id}/analyze` | Run the three-tier extraction (cache-aware) |
| `POST` | `/api/projects/{id}/share` | Mint or rotate the client Q&A token |
| `POST` | `/api/projects/{id}/accept` | Record the decision; 409 on open variables or score < 68, `?force=true` to override |
| `POST` | `/api/projects/{id}/decline` | Archive without destroying |
| `GET` | `/api/projects/{id}/missing-details` | Public read-only view of the missing variables (no auth) |
| `GET` | `/api/public/{token}` | Client-facing brief and open questions (no auth) |
| `POST` | `/api/public/{token}/answers` | Submit client answers (legacy path, still supported) |
| `GET` | `/api/briefs/{id}` | Brief + persisted turns + similar past briefs + SOW version |
| `GET` | `/api/briefs/{id}/similar` | Owner-scoped cosine search over past briefs (≥ 0.70) |
| `POST` | `/api/briefs/{id}/sow` | Compile a SOW; 409 with `detail.blocking` unless `force: true` |
| `GET` | `/api/briefs/{id}/sow/latest` | Latest SOW snapshot and its SHA-256 hash |
| `GET` | `/api/briefs/{id}/negotiation` | Turn history, open items and any pending round |
| `POST` | `/api/briefs/{id}/negotiation/counter` | Freelancer opens another round on the same link |
| `GET` | `/api/qa/{token}` | Client portal state: questions, persisted turns, pending round (no auth) |
| `POST` | `/api/qa/{token}/preview` | Deterministic, read-only score projection (no auth) |
| `POST` | `/api/qa/{token}` | One client turn: anchored delta review, persisted, then pause (no auth) |
| `GET` | `/api/samples/brief?exclude_id=` | One of five messy briefs; never the excluded id |

---

## Design Principles

1. **The model is not trusted with shape.** Pydantic validates every response; a repair pass is cheaper than a crashed UI.
2. **Failover is invisible, degradation is labelled.** Users never see a provider error, but they always know which engine answered.
3. **Capacity is a routing input.** The cheapest, fastest path is chosen before the request is sent, not after it fails.
4. **A wrong code must never cost you your work.** Validation happens before any session mutation.
5. **The score is the server's, the highlight is the browser's.** Instant feedback is local; the number that gates a signature is computed, stored, and auditable.
6. **Every gap becomes a question the client can answer.** A finding that cannot be phrased as a one-message question is not actionable, so it is not a finding.

---

## License

Built for the hackathon sprint. Source is provided as-is for review and demonstration.
