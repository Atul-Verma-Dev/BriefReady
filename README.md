# BriefReady

**The brief is the contract. Interrogate it before you sign it.**

BriefReady is a risk-mitigation CRM for freelancers and small agencies. It reads a vague client request, extracts the commercial variables the client never named, prices the ambiguity, and turns the gaps into a no-login Q&A link the client can answer in two minutes. The scope that comes back is defensible — and it is written down.

**Live:** [https://brief-ready-phi.vercel.app](https://brief-ready-phi.vercel.app)

---

## Live Deployment

Two decoupled Vercel projects, one product:

| Layer | Project | Runtime | Config |
| --- | --- | --- | --- |
| Frontend | `frontend/` | Vite SPA, static edge delivery | `vercel.json`: `framework: vite`, `buildCommand: npm run build` → `dist`, SPA catch-all rewrite so `/q/:token` resolves on refresh |
| Backend | `backend/` | FastAPI as a Python serverless function | `vercel.json`: `framework: fastapi`, region `sin1`, `maxDuration: 60`; `pyproject.toml` pins the entrypoint `app.main:app` |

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
4. **Ask** — one magic link (`/q/:token`, also aliased at `/qa/:token`), no login, no account. The client answers the exact questions that are blocking sign-off, as a structured form or one free-form reply.
5. **Negotiate** — replies are reviewed against the brief, persisted as turns, and scored again. The brief itself stays immutable.
6. **Compile** — a deterministic Statement of Work turns the confirmed terms into a Markdown contract with a SHA-256 scope lock, printable to PDF through the browser.
7. **Claim** — an emailed one-time code permanently links the anonymous workspace to an account, so nothing created before signup is lost.

The output is not a summary. It is a list of decisions the client has to make before you can price the work.

---

## Core Architecture

```mermaid
flowchart LR
    A[React + Vite SPA<br/>Vercel static] -->|VITE_API_URL · CORS| B[FastAPI<br/>Vercel · sin1 · 60s]
    B --> C{Brief length}
    C -->|≤ 18k chars| D[Groq<br/>openai/gpt-oss-20b<br/>7s hard timeout]
    C -->|> 18k chars, uncut| E[Gemini<br/>gemini-3.5-flash-lite<br/>30s timeout]
    D -->|timeout / 429 / unavailable / schema fail| E
    E -->|unavailable / schema fail| F{Live AI required?<br/>key set or production}
    F -->|no| G[Deterministic rules<br/>briefready-rules-v1]
    F -->|yes| H[429 or 503<br/>retryable, no fake result]
    D --> I[Pydantic AIExtraction]
    E --> I
    G --> I
    I --> J[(Neon PostgreSQL<br/>8 tables · brief_state JSONB<br/>pgvector when available)]
    B --> K[Brevo OTP<br/>otp_codes table]
    A --> L[Public Q&A portal<br/>/q/:token]
    L --> B
```

### Backend — FastAPI

A single stateless ASGI app (`backend/app/main.py`) deployed as a Vercel Python function (`maxDuration: 60`, region `sin1`). Routers split cleanly into `auth`, `projects`, `briefs`, `qa`, `public`, and `samples`, with the repository layer abstracted behind `build_repository()` so the same code runs against Neon in production and an in-memory store for local demos and judging.

Every request that mutates a brief passes through Pydantic first. `AIExtraction` is the contract: `summary`, 1–6 `confirmed` items, up to 5 `unclear` and 6 `missing` questions (each with `label`, `question`, `why`, `severity`), up to 6 `risk_flags`, and a `verdict`. The prompt asks for a tighter shape (2–5 confirmed, 1–4 unclear, 1–5 missing, 2–5 flags), but the schema is the hard boundary. A model that hallucinates a shape is rejected at the boundary, repaired once with the validation error fed back, and never reaches React.

Brief payloads are accepted up to **300,000 characters** (`ProjectCreate`, `ProjectUpdate`, `AnalyzeRequest`), and the extraction prompt receives the brief **uncut**. There is no fixed character cut-off in the prompt path: a brief under 18,000 characters goes to Groq in full, and anything longer goes to Gemini in full. The 18,000-character line is a capacity decision, not truncation.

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

- **Tier 1 — Groq (`openai/gpt-oss-20b`).** Briefs ≤ 18,000 characters, `reasoning_effort: low`, `temperature: 0`, JSON mode, 1,900-token completion reserve, and a hard **7-second** `httpx` timeout. A timeout aborts the whole Groq pipeline immediately — it does not spend a second seven seconds on the next candidate, because a stalled socket means the network path is the problem, not the model id. The candidate list is `GROQ_MODEL` followed by `openai/gpt-oss-20b`, de-duplicated.
- **Tier 2 — Google Gemini (`gemini-3.5-flash-lite`).** Receives everything over 18,000 characters **uncut**, and receives every Groq failure: rate limit, retired model id, transport error, or a response that fails Pydantic after its repair pass. Same `SYSTEM_PROMPT`, same contract, `responseMimeType: application/json`, 2,400 output tokens, a 30-second total timeout (10-second connect), one repair attempt.
- **Tier 3 — `briefready-rules-v1`.** A deterministic engine with 8 risk regexes, deliverable and feature detection, and currency/date/acceptance/revision parsing. It runs **only when no model key is configured and `ENVIRONMENT` is not `production`** — tests and local demos. With a live key, or in production, a failed pipeline returns a retryable `429` (rate limit) or `503` (unavailable). It never writes a rules result to production telemetry.

Tier transitions are silent. A brief over the capacity ceiling does not produce an error, a banner, or a downgrade notice — capacity routing is an implementation detail, not a user problem.

Failover is honest about itself. Each response carries `engine`, `model`, `model_used`, `fallback`, `latency_ms`, and `validation_failures`, and every attempt is written to `analysis_events` — the telemetry table behind the public `/api/telemetry` endpoint. The UI badge reads `model_used` from the response; it is never hardcoded. `/system-status` filters its ledger against a shipped-model allowlist (`openai/gpt-oss-20b`, `gemini-3.5-flash-lite`), so a stale telemetry row can never render as an inference engine.

### Risk scoring, not vibes

`severity` is the impact tier and it weights the score. The math lives in `backend/app/analysis.py` and runs on the server, once per extraction and again after every client answer:

```
missing:     critical −15 · high −8 · medium −4 · low −2
unclear:     half the missing penalty, minimum −1
concessions: half the missing penalty, minimum −1
risk_flags:  no deduction — a warning is a label, not an unpriced variable
critical still open → score capped at 64
final score clamped to 10…100
```

- **critical** is reserved exclusively for contractual pillars — total price, final deadline, IP/usage rights. Never more than one.
- **high** covers missing functional boundaries (acceptance criteria, payment schedule, core deliverable).
- **medium** and **low** cover operational and cosmetic gaps.

While any critical variable is open, the score stays at or below 64, under the 65 signable line. The moment no critical variable remains open, the cap lifts and 100/100 is reachable. A brief that *discloses* its own open questions is scored higher than an equally detailed brief that hides them — because disclosure is a signable quality. The prompt explicitly forbids converting a client's own "Clarifications Required" list into findings, which is the failure mode that makes every AI scoping tool feel like a nag.

The score is not a decoration: it is stored on the row, returned with the project, and it gates acceptance and contract generation.

### Frontend — React + Vite

- **Landing** (`/`) — the pitch, the risk engine explainer, the FAQ.
- **Dashboard** (`/dashboard`) — brief pipeline, portfolio health, activity feed, recent briefs.
- **Workspace** (`/workspace/:id`) — split-screen ingestion, live notebook, scope thermometer, risk actions, SOW panel, negotiation timeline, risk memory.
- **Client portal** (`/q/:token`, alias `/qa/:token`) — rendered **outside** `AuthProvider` entirely, so a magic link never touches a session, a modal, or a cookie.
- **System status** (`/system-status`) — engine and database state for judges and operators.
- **404** — a real page, not a blank route, for expired or unknown links.

The split of responsibility is deliberate and worth stating plainly:

| Runs in the browser | Runs on the server |
| --- | --- |
| 16-rule regex risk lexicon (`lib/toxic.js`) | Scope Health scoring (`app/analysis.py`) |
| Highlighting, margin notes, instant feedback | Pydantic extraction + repair |
| Draft autosave, optimistic UI, recent-briefs cache | Accept gating, ownership checks, telemetry |
| Clipboard copy (question, all questions, Q&A link) | Brevo OTP, session claim, JSONB persistence |

Session identity is a UUID cookie (`br_session`) dropped on first visit, mirrored to `localStorage` and sent as `X-Session-Id` — which is why a judge can parse a brief, generate a link, answer it in an incognito window, and *then* claim the workspace by OTP.

Two Round 3 client behaviours are worth naming:

- **Recent briefs follow you.** `POST /api/projects/{id}/open` persists `last_opened_at`. The browser keeps a per-owner cache of the last **8** briefs (`RECENT_BRIEFS_LIMIT`) and namespaces it by email or session, so switching accounts never leaks a list. A 2-second guard stops a double click from sending two requests.
- **Phones are first-class, desktop is untouched.** All mobile rules use Tailwind `max-md:` variants and `@media (max-width: 767px)` blocks only. Layout at 768px and above is unchanged.

Error handling is explicit. Idempotent `GET`s retry twice (700ms, 1500ms) on `502`, `503`, or `504`, so a cold Neon or Vercel start does not flash an error. An offline browser gets an "You're offline" message instead of a stack trace. A `429` or `503` returns `retry_after_seconds`, and the workspace counts down before re-enabling analysis.

### Database — Neon PostgreSQL

One primary table, `projects`, with the entire brief state in a `brief_state` **JSONB** column. During a sprint this removes migrations from the critical path; the schema still enforces the invariants that matter (`client_token` uniqueness, session and token indexes). **Eight tables** in total:

| Table | Purpose |
| --- | --- |
| `projects` | Brief text, status, health score, `brief_state` JSONB, client token, `last_opened_at` |
| `sessions` | `session_id → email`, so a claimed session keeps its identity before it owns a brief |
| `accounts` | Display names, independent of workspace state |
| `analysis_events` | Per-attempt engine, model, latency, validation outcome |
| `otp_codes` | Code, expiry, attempt counter, last-send stamp — serverless instances share no memory |
| `negotiation_turns` | One row per client or freelancer exchange, with score before/after and the delta items |
| `sow_snapshots` | Versioned Statement of Work Markdown, its SHA-256 hash, forced-override flag and unresolved risks |
| `brief_embeddings` | `vector(768)` embedding per brief plus outcome, score and risk pillars (created only when the extension exists) |

Two hardening details matter in a serverless runtime:

- **The pool is deliberately tiny.** `asyncpg.create_pool(min_size=1, max_size=3)` with a 30-second command timeout and a 15-second connect timeout. `statement_cache_size=0` is set because Neon's `-pooler` endpoint runs PgBouncer in transaction mode, where a cached statement plan dies after DDL (`InvalidCachedStatementError`). Every concurrent Vercel instance keeps its own pool, so a small ceiling keeps Neon under its connection limit during a traffic spike.
- **TLS is not optional.** `sslmode` is parsed out of the DSN and stripped before `asyncpg` sees it. `disable` maps to `ssl=False`; `prefer`, `require`, `verify-ca`, and `verify-full` map to `ssl="require"`; and any non-local host defaults to TLS.

### Serverless guards

`RUN_SCHEMA_INIT` (default `true`) applies `schema.sql` idempotently (`CREATE TABLE IF NOT EXISTS`) on cold start, so a fresh environment self-heals without a manual migration step. The pgvector blocks are wrapped in `DO $$` guards with an `EXCEPTION` handler, so a database without the extension still applies the rest of the schema.

`ENVIRONMENT=production` flips `build_repository(..., strict=True)`. In strict mode a failed database connection is **fatal**: the function refuses to start rather than quietly swapping in the in-memory store, where every request would answer `200` while writing to a dict nobody can read.

### Authentication — Brevo OTP with a safe switch

Codes are six digits generated with `secrets.randbelow`, stored in Postgres against the email, single-use, compared with `secrets.compare_digest`, and governed by three constants in `backend/app/otp.py`:

- **10-minute TTL** (`OTP_TTL_SECONDS = 600`).
- **5-attempt burn limit** (`MAX_ATTEMPTS`) — the fifth miss deletes the row, so no further guesses are accepted, and the response is `429`.
- **15-second resend cooldown** (`RESEND_COOLDOWN_SECONDS`), enforced server-side.

State lives in the repository, not a module dict, because Vercel may serve `verify-otp` from a different instance than `request-otp`. If Brevo delivery fails and `OTP_DEV_MODE` is off, the code is cleared and the request returns `502` rather than leaving a guessable row behind.

Two details worth calling out:

- **Wrong code is `400`, never `401`.** A mistyped digit is a validation error, not an authentication failure. Only a missing or malformed session can produce `401`, so no client-side interceptor is tempted to nuke a valid session.
- **Account switching is pre-flighted.** `POST /api/auth/verify-otp` accepts `claim: false`, which validates the code without touching the caller's session or consuming the code. The frontend verifies first, and only tears down the current workspace after a `200`.

Claiming **merges** histories: the anonymous session's briefs join the account, the account's older briefs stay, and embeddings are re-assigned to the verified email. Sign-out detaches the identity and keeps every brief.

### Signability gates

Acceptance is a server decision, not a button state. One helper, `blocking_variables()` in `sow_generator.py`, defines the gate: every unresolved `missing` variable, plus a synthetic blocker when Scope Health is **below 65**.

- `POST /api/projects/{id}/accept` returns **409** with a `detail.blocking` list while anything blocks. `?force=true` is the explicit "absorb the risk" path, and the workspace only sends it after a modal has named the unpriced variables.
- `PATCH /api/projects/{id}` with `status=accepted` applies the same gate without an override.
- `POST /api/briefs/{id}/sow` applies the same gate and returns **409** with `detail.blocking` unless `force: true`.
- A client portal for an accepted brief returns **409** on further answers — a signed scope is closed.
- Re-analysing, sharing, or opening a new negotiation round on an accepted brief returns **409**; an edit cannot silently reopen a signed scope.
- `POST /api/briefs/{id}/reopen` returns an accepted or declined brief to active review (`pending_client` when questions remain, otherwise `drafting`) and keeps turns, answers, and SOW snapshots.

### Staleness, not false cache hits

`brief_state.analyzed_text` stores the exact string an extraction came from. Re-analysing is a cache hit only when the submitted text still equals `analyzed_text` — never `brief_text`, which autosave has usually overwritten with an edited draft. A cache hit returns the original `latency_ms` and is flagged `is_cached`, and it writes no telemetry, so the average is not dragged down by repeat clicks.

### Telemetry, bounded

`/api/telemetry` is public, read-only, and deliberately narrow: the last 5,000 events, engine mix, latency, p95, primary success rate, validation-failure rate, a seven-day trend, and at most six model rows. No brief text, no client names, no emails. The trend is grouped by the browser's timezone offset (bounded to ±840 minutes) so "today" does not report as yesterday.

---

## Tech Stack

**Frontend**

- React 18.3 · React Router 6.28
- Vite 6.0 (`@vitejs/plugin-react` 4.3)
- Tailwind CSS 3.4 · PostCSS · Autoprefixer
- Framer Motion 11 (page and modal transitions)
- lucide-react (icon set)

**Backend**

- Python 3.12 (`pyproject.toml`: `>=3.12,<3.13`, so `asyncpg` always resolves a wheel on Vercel)
- FastAPI ≥ 0.115 · Uvicorn
- Pydantic v2 ≥ 2.9 (`EmailStr`, strict field validators, model validation at the AI boundary)
- httpx ≥ 0.27 (async clients with explicit timeouts for Groq, Gemini, Brevo)
- asyncpg ≥ 0.29 (connection pool, JSONB round-trips)
- python-dotenv · email-validator

**Services**

- Vercel — frontend (Vite static) and backend (Python function, `sin1`, 60s)
- Neon PostgreSQL — serverless Postgres, JSONB state, pooled 1–3 connections
- Groq (`openai/gpt-oss-20b`) — primary inference
- Google Gemini (`gemini-3.5-flash-lite`) — capacity and failover pipeline
- Gemini embeddings (`GEN_MODEL_EMBEDDING`) — historical risk memory
- Brevo — transactional OTP email

---

## Environment Variables

### Backend — `backend/.env` (and the Vercel project)

| Key | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Production: yes | Neon/Postgres DSN. Empty → in-memory repository (local demo only). `sslmode` is honoured and stripped before the pool is created. |
| `GROQ_API_KEY` | Production: yes | Primary inference key. Empty → Gemini; with neither key, the deterministic rules engine (non-production only). |
| `GROQ_MODEL` | No | Primary Groq model id. Default `openai/gpt-oss-20b`. The router retries the same id once, then falls through to Gemini. |
| `GROQ_FALLBACK_MODEL` | No | Loaded into settings (`llama-3.3-70b-versatile` by default) but not used by the extraction router. Kept for compatibility; the pipeline fails over to Gemini, not to a second Groq id. |
| `GEMINI_API_KEY` | No | Second-tier key. `GOOGLE_API_KEY` is accepted as an alias. |
| `GEN_MODEL_FLASH` | No | Gemini model id. Default `gemini-3.5-flash-lite`. |
| `GEN_MODEL_EMBEDDING` | No | Gemini embedding model id for historical risk memory (e.g. `gemini-embedding-2`). Read dynamically; empty → risk memory reports `unavailable` and every flow still works. |
| `BREVO_API_KEY` | Production: yes | OTP delivery. Empty → mock channel returning `dev_code` when `OTP_DEV_MODE` is on. |
| `BREVO_SENDER_EMAIL` | No | Verified Brevo sender. Default `no-reply@briefready.app`. |
| `BREVO_SENDER_NAME` | No | Sender display name. Default `BriefReady`. |
| `OTP_DEV_MODE` | No | `true` returns the code to the client for local testing. Default `true`; set `false` in production. |
| `SEED_DEMO` | No | `true` seeds demo briefs at startup. Default `false`. Note: the shipped `backend/.env.example` sets it to `true`; demo data is also opt-in via `POST /api/projects/demo`. |
| `RUN_SCHEMA_INIT` | No | `true` applies `schema.sql` on startup (idempotent). Default `true`; set `false` after applying the schema once with `psql`. |
| `CORS_ORIGINS` | Production: yes | Comma-separated allowlist, exact origins, no trailing slash. Defaults to the four localhost dev/preview origins. Localhost on any port is always allowed by regex. |
| `ENVIRONMENT` | Production: yes | `development` or `production`. In production a failed DB connection is fatal, and the rules engine can never answer an extraction. |

### Frontend — `frontend/.env` (and the Vercel project)

| Key | Required | Description |
| --- | --- | --- |
| `VITE_API_URL` | Production: yes | API origin (e.g. `https://brief-ready-theta.vercel.app`). Empty in development; the Vite proxy forwards `/api` to `127.0.0.1:8000`. |
| `VITE_PUBLIC_APP_URL` | No | Public origin used to build client Q&A links. Empty → the current browser origin, which is correct on Vercel. Set it when the app is viewed on localhost but the link must open elsewhere. |

> Never commit `.env`. Only `.env.example` belongs in the repository, and it contains safe defaults and blank secret keys — no secrets. On Vercel, paste values unquoted; the dashboard stores them literally.

---

## Local Setup

**Prerequisites:** Python 3.12, Node 18+, npm. A Neon database and provider keys are optional — BriefReady runs end-to-end without them.

### 0. Clone the repository

```bash
git clone https://github.com/Atul-Verma-Dev/BriefReady.git
cd BriefReady
```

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

With no keys and `ENVIRONMENT=development`, extraction falls through to `briefready-rules-v1`. That path is closed in production by design.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to port `8000`, so no CORS or URL configuration is needed in development.

### 3. First run (no keys, no database)

1. Paste a vague brief on `/dashboard` → **New brief** (or load the sample bank: five messy briefs, never the same one twice in a row).
2. Run the analysis. Without `GROQ_API_KEY`, the deterministic engine returns a fully typed extraction.
3. Open the workspace, click **Generate link**, and open `/q/:token` in an incognito window.
4. Answer as a structured form or one free-form reply. The sticky bar previews the score before you send, the reply is persisted in `negotiation_turns`, and it survives every refresh.
5. Back in the workspace, read the **Negotiation Diff**, open a follow-up round, and compile a **Statement of Work** (force it to see the explicit exclusions).
6. Claim the workspace with an email; with `OTP_DEV_MODE=true` the six-digit code is shown in the UI.

### 4. Tests

`pytest` is a development dependency and is deliberately absent from `requirements.txt` (the Vercel bundle stays lean).

```bash
cd backend
.venv/bin/pip install pytest
.venv/bin/python -m pytest tests -q
```

The suite runs with no database and no keys: `conftest.py` pins `ENVIRONMENT`, `DATABASE_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `RUN_SCHEMA_INIT`, `SEED_DEMO`, and `OTP_DEV_MODE` **before** importing the app, so `backend/.env` can never leak a live Neon DSN or a paid key into a test run.

**64 tests** across nine files:

| File | Tests | Area |
| --- | --- | --- |
| `test_memory.py` | 4 | Embedding slice, cosine search, fail-open memory |
| `test_negotiation.py` | 6 | Anchored delta review, concessions, pause semantics |
| `test_recent_briefs.py` | 6 | `last_opened_at`, ownership, recent-brief isolation |
| `test_refresh_persistence.py` | 4 | Turns survive reload, brief text stays immutable |
| `test_round4.py` | 10 | Structured and quick replies, follow-up rounds, contradiction demotion, re-analysis |
| `test_round5.py` | 9 | Score cap at 64, accept gate at 65, force path, reopen |
| `test_round6.py` | 16 | 300k payload bound, uncut routing, 429/503 gate, embedding slices |
| `test_samples.py` | 5 | Sample rotation and exclusions |
| `test_sow.py` | 4 | Deterministic Markdown, versioning |

### 5. Risk memory (optional)

Run once against Neon (or any Postgres with pgvector):

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

`RUN_SCHEMA_INIT=true` then creates `brief_embeddings` on the next start. Without pgvector, startup logs one notice and every feature except similarity search still works. Set `GEN_MODEL_EMBEDDING` to the embedding model your key can call.

### 6. Production deploy (two Vercel projects, no code changes)

1. **Backend project** — root directory `backend`. Set `DATABASE_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `GEN_MODEL_EMBEDDING`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `ENVIRONMENT=production`, `OTP_DEV_MODE=false`, and `CORS_ORIGINS` to the exact frontend origin.
2. **Frontend project** — root directory `frontend`. Set `VITE_API_URL` to the backend origin. Optionally set `VITE_PUBLIC_APP_URL` to the frontend origin.
3. **Schema** — either leave `RUN_SCHEMA_INIT` at its default for an idempotent cold-start apply, or run `psql "$DATABASE_URL" -f backend/schema.sql` once and set `RUN_SCHEMA_INIT=false`.
4. **Verify** — `GET /api/health` should report `"database":"postgres"` and `"otp_mode":"brevo"`; an `OPTIONS` preflight from the frontend origin should echo that exact origin in `access-control-allow-origin`.

`backend/vercel.json` pins the FastAPI framework, region, and function budget; `frontend/vercel.json` adds the SPA rewrite so `/q/:token` deep links resolve.

---

## Round 3 — Persistence, Contracts and Risk Memory

### Client replies that survive a refresh

Client answers are never written into `projects.brief_text`. Every exchange is a row in
`negotiation_turns` (`actor`, `turn_number`, `payload_json`, `score_before`, `score_after`,
`score_delta`, `delta_items_json`). `GET /api/projects/{id}` (and `/api/briefs/{id}`) returns the
ordered turns, so the Live Notebook rebuilds the formatted client-reply block after `F5` with **zero
LLM calls**. The original brief stays immutable, and re-analysis never mines the client's answers for
new questions.

### Multi-turn negotiation without an infinite loop

The client portal is one free-form textarea or a structured form. Two speeds keep it honest:

- **Preview** (`POST /api/qa/{token}/preview`) is deterministic: field-completion math, the 16
  server-side regex risk rules and a Scope Health projection. No LLM, no database write.
- **Submit** (`POST /api/qa/{token}`) runs an **anchored delta review**: Groq → Gemini → rules. The
  model sees the original brief as read-only context (bounded to 6,000 characters), the locked items, the
  open items it may evaluate by id, and the client's new reply (bounded to 4,000 characters). It is
  forbidden from mining the brief for new questions. `scope_concessions` is uncapped in count but only
  accepted for explicit new scope or an explicit contradiction of a locked constraint.

Resolved items become confirmed answers and stay locked (monotonic closure). After a client turn the
server **pauses**: it never auto-sends a follow-up. Only the freelancer can open another round
(`POST /api/briefs/{id}/negotiation/counter`), and there is deliberately **no turn cap**.

### Deterministic Statement of Work

`sow_generator.py` is pure Python: no LLM, no PDF library, no network. It compiles the brief's JSONB
record plus the confirmed Q&A log into Markdown with a metadata block, overview, deliverables, scope
boundaries, timeline, budget, revision/acceptance terms, and the Q&A log. When `force=true` and
variables remain open, it injects **Assumed Risks & Explicit Exclusions** naming each item and its
severity. The SHA-256 is computed over the contract body, so identical inputs always produce an
identical hash. Export uses `window.print()` with a dedicated `@media print` stylesheet (A4, 16mm ×
15mm margins), which keeps Unicode and currency symbols intact and adds nothing to the serverless
bundle.

### pgvector historical risk memory

`brief_embeddings` stores a 768-dimension, L2-normalised Gemini embedding per brief. The model id is
read from `GEN_MODEL_EMBEDDING` at call time. Texts up to **24,000 characters** are embedded as-is;
longer texts use a start (8k) + middle (8k) + bottom (8k) slice joined by `[...]`, so the pricing and
timeline tail is never lost. Embeddings are written when a brief is analyzed, accepted,
force-accepted, declined, reopened or answered — never pre-seeded: a new account starts clean.

`GET /api/briefs/{id}/similar` runs a strictly owner-scoped cosine query
(`1 - (embedding <=> $1)`) and returns the top three matches at ≥ 0.70, prioritising declined, forced
and low-health briefs. Every embedding path is fail-open: a missing key, a rate limit or the
**5-second** timeout logs cleanly and sets `memory_status` to `degraded` or `unavailable` without
touching the core flow.

---

## API Surface

All routes are mounted under the `/api` prefix. Session routes read `X-Session-Id` (or the
`br_session` cookie). "Owner" means the session, or an email that session was verified into.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | Service name, version and docs pointer |
| `GET` | `/api/health` | Service, database, engine, embedding and OTP channel state |
| `GET` | `/api/telemetry?tz_offset=` | Public aggregates: engine mix, latency, p95, failure rate, 7-day trend (`tz_offset` −840…840) |
| `POST` | `/api/auth/request-otp` | Send a six-digit code (`429` inside the 15s cooldown, `502` if delivery fails in production) |
| `POST` | `/api/auth/verify-otp` | Validate a code; `claim: false` pre-flights without touching the session; `400`/`429` on a bad code |
| `POST` | `/api/auth/signout` | Detach the identity, keep the briefs |
| `POST` | `/api/auth/name` | Save a display name (`409` until claimed) |
| `GET` | `/api/auth/me` | Current session identity |
| `GET` | `/api/projects` | List the session's briefs plus every brief the email owns |
| `POST` | `/api/projects` | Create a brief (`201`; `brief_text` ≤ 300,000 chars) |
| `POST` | `/api/projects/demo` | Load demo briefs into an empty workspace (`201`; no-op if briefs exist) |
| `GET` `PATCH` `DELETE` | `/api/projects/{id}` | Read, edit, or delete a brief (`204` on delete) |
| `POST` | `/api/projects/{id}/open` | Persist `last_opened_at` for recent-brief ordering |
| `POST` | `/api/projects/{id}/analyze` | Run the three-tier extraction (cache-aware; `409` if accepted, `422` under 20 chars, `429`/`503` from the AI gate) |
| `POST` | `/api/projects/{id}/share` | Mint or rotate the client Q&A token (`409` if accepted or not analyzed) |
| `POST` | `/api/projects/{id}/accept?force=` | Record the decision; `409` with `detail.blocking` on open missing variables or score < 65 |
| `POST` | `/api/projects/{id}/decline` | Archive without destroying |
| `GET` | `/api/projects/{identifier}/missing-details` | Public read-only view of the missing variables (no auth) |
| `GET` | `/api/briefs/{id}` | Brief + persisted turns + similar briefs + SOW version |
| `POST` | `/api/briefs/{id}/reopen` | Return an accepted/declined brief to active review, keeping history |
| `GET` | `/api/briefs/{id}/similar` | Owner-scoped cosine search over past briefs (≥ 0.70, top 3) |
| `POST` | `/api/briefs/{id}/sow` | Compile a SOW; `409` with `detail.blocking` unless `force: true` |
| `GET` | `/api/briefs/{id}/sow/latest` | Latest SOW snapshot and its SHA-256 hash (`404` if none) |
| `GET` | `/api/briefs/{id}/negotiation` | Turn history, open items and any pending round |
| `POST` | `/api/briefs/{id}/negotiation/counter` | Freelancer opens another round on the same link (`409` if accepted) |
| `GET` | `/api/qa/{token}` | Client portal state: questions, persisted turns, pending round (no auth; `409` if not analyzed) |
| `POST` | `/api/qa/{token}/preview` | Deterministic, read-only score projection (no auth) |
| `POST` | `/api/qa/{token}` | One client turn: anchored delta review, persisted, then pause (no auth; `409` if accepted) |
| `GET` | `/api/public/{token}` | Original typed client brief payload (no auth, legacy shape) |
| `POST` | `/api/public/{token}/answers` | Structured answers, legacy path, still supported (no auth) |
| `GET` | `/api/samples/brief?exclude_id=&exclude_ids=` | One of five messy briefs; never repeats the excluded id |
| `GET` | `/api/samples/brief/{sample_id}` | A specific sample by id |

`GET /api/docs` and `GET /api/openapi.json` expose the generated contract.

---

## Design Principles

1. **The model is not trusted with shape.** Pydantic validates every response; a repair pass is cheaper than a crashed UI.
2. **Failover is invisible; outages are honest.** Capacity routing and Groq-to-Gemini failover happen silently, and in production a provider outage asks the user to retry instead of faking a rules-based answer.
3. **Capacity is a routing input.** The cheapest, fastest path is chosen before the request is sent, not after it fails.
4. **A wrong code must never cost you your work.** Validation happens before any session mutation.
5. **The score is the server's, the highlight is the browser's.** Instant feedback is local; the number that gates a signature is computed, stored, and auditable.
6. **Every gap becomes a question the client can answer.** A finding that cannot be phrased as a one-message question is not actionable, so it is not a finding.

---

## Product Roadmap

**Near term (1–2 months)**

- PDF, DOCX, and raw `.eml` brief ingestion alongside paste-to-ingest.
- Server-generated signed PDF downloads independent of browser print settings.
- Client-reply email alerts when a client submits clarifications on a Magic Link.
- Live AI outage monitoring and automated alerting on `429`/`503` spikes and latency.

**Mid term (3–4 months)**

- Cryptographically verifiable client e-signatures bound directly to the Scope-Lock SHA-256 hash.
- Automated, numbered change-order addendums when a client introduces post-lock scope.
- Async background job queues for large briefs so long extractions never wait on a single serverless request.
- Reusable clause templates for common engagement models (fixed-bid, milestone, retainer).

**Long term (6+ months)**

- Multi-seat agency workspaces with role-based ownership and shared `pgvector` risk memory.
- Opt-in, anonymised risk benchmarks by niche for brand-new workspaces.
- Linear, Jira, Notion, Stripe, and Razorpay integrations plus a public API with webhooks.

---

## License

Built for the hackathon sprint. Source is provided as-is for review and demonstration.
