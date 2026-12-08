# BriefReady

**The brief is the contract. Interrogate it before you sign it.**

BriefReady is a risk-mitigation CRM for freelancers and small agencies. It reads a vague client request, extracts the commercial variables the client never named, prices the ambiguity, and turns the gaps into a no-login Q&A link the client can answer in two minutes. The scope that comes back is defensible — and it is written down.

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
2. **Flag locally** — a zero-request regex pass highlights toxic language (`ASAP`, `simple clone`, `exposure + a small fee`) before anything leaves the browser.
3. **Extract** — a dual-engine router forces the model into a strict Pydantic schema: `confirmed`, `unclear`, `missing`, `risk_flags`, and a blunt signability `verdict`. Every gap carries an impact tier, and the tier drives a weighted Scope Health score.
4. **Ask** — one magic link (`/q/:token`), no login, no account. The client answers the exact questions that are blocking sign-off.
5. **Merge** — answers fold back into the brief, questions become confirmed scope, and the dashboard updates.
6. **Claim** — an emailed one-time code permanently links the anonymous workspace to an account, so nothing created before signup is lost.

The output is not a summary. It is a list of decisions the client has to make before you can price the work.

---

## Core Architecture

```mermaid
flowchart LR
    A[React + Vite SPA] -->|/api proxy| B[FastAPI on Vercel]
    B --> C{Token Router}
    C -->|brief ≤ 18k chars| D[Groq<br/>gpt-oss-20b]
    C -->|brief > 18k chars| E[Gemini<br/>flash-lite]
    D -->|timeout / 429 / schema fail| E
    E -->|unavailable| F[Deterministic rules engine<br/>briefready-rules-v1]
    D --> G[Pydantic AIExtraction]
    E --> G
    F --> G
    G --> H[(Neon PostgreSQL<br/>projects.brief_state JSONB)]
    B --> I[Brevo OTP]
    A --> J[Public Q&A portal<br/>/q/:token]
    J --> B
```

### Backend — FastAPI

A single stateless ASGI app (`backend/app/main.py`) deployed as a Vercel Python function (`maxDuration: 60`, region `sin1`). Routers split cleanly into `auth`, `projects`, and `public` (the client portal), with the repository layer abstracted behind `build_repository()` so the same code runs against Neon in production and an in-memory store for local demos and judging.

Every request that mutates a brief passes through Pydantic first. `AIExtraction` is the contract: `summary`, 1–6 `confirmed` items, up to 5 `unclear` and 6 `missing` questions (each with `label`, `question`, `why`, `severity`), `risk_flags`, and a `verdict`. A model that hallucinates a shape is rejected at the boundary, repaired once with the validation error fed back, and never reaches React.

### The Calculated Silent Token Router

The interesting engineering is in `backend/app/ai.py`, and it exists because Groq's free tier is **8,000 tokens per minute, and TPM bills prompt plus completion**.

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

- **≤ 18,000 characters** → Groq (`openai/gpt-oss-20b`, `reasoning_effort: low`, `temperature: 0`, JSON mode) with a hard **5-second** timeout. A stalled socket used to hold the spinner for ~30s before failover; now it fails fast.
- **> 18,000 characters** → skip Groq entirely and go straight to Gemini (`gemini-3.5-flash-lite`, `responseMimeType: application/json`). No error, no banner, no user-visible seam. This is the *silent* part: capacity routing is an implementation detail, not a user problem.
- **Groq unavailable, rate-limited, timed out, or schema-invalid after its repair pass** → the same Gemini pipeline, same Pydantic contract, one repair attempt.
- **Both providers down** → a deterministic rules engine (`briefready-rules-v1`): 8 risk regexes, deliverable and feature detection, currency/date/acceptance/revision parsing. The demo never dies, and the response is labelled with the engine that produced it.

Failover is honest about itself. Each response carries `engine`, `model`, `model_used`, `fallback`, `latency_ms`, and `validation_failures`, and every attempt is written to `analysis_events` — the telemetry table behind the public `/api/telemetry` endpoint. The UI badge reads `model_used` from the response; it is never hardcoded.

### Risk scoring, not vibes

`severity` is the impact tier and it weights the score:

- **critical** is reserved exclusively for contractual pillars — total price, final deadline, IP/usage rights. Never more than one.
- **high** covers missing functional boundaries (acceptance criteria, payment schedule, core deliverable).
- **medium** and **low** cover operational and cosmetic gaps.

A single critical gap caps the health score at 65. A brief that *discloses* its own open questions is scored higher than an equally detailed brief that hides them — because disclosure is a signable quality. The prompt explicitly forbids converting a client's own "Clarifications Required" list into findings, which is the failure mode that makes every AI scoping tool feel like a nag.

### Frontend — React + Vite

- **Landing** (`/`) — the pitch, the risk engine explainer, the FAQ.
- **Dashboard** (`/dashboard`) — brief pipeline, portfolio health, activity feed.
- **Workspace** (`/workspace/:id`) — split-screen ingestion, live notebook, the extracted checklist, share/accept/decline actions.
- **Client portal** (`/q/:token`) — rendered **outside** `AuthProvider` entirely, so a magic link never touches a session, a modal, or a cookie.
- **System status** (`/system-status`) — engine and database state for judges and operators.

Session identity is a UUID cookie dropped on first visit, which is why a judge can parse a brief, generate a link, answer it in an incognito window, and *then* claim the workspace by OTP. Scope Health math and toxic-language highlighting run client-side, so the first interaction is instant and offline-safe.

### Database — Neon PostgreSQL

One primary table, `projects`, with the entire brief state in a `brief_state` **JSONB** column. During a sprint this removes migrations from the critical path; the schema still enforces the invariants that matter (`client_token` uniqueness, session and token indexes). Supporting tables are deliberately small:

| Table | Purpose |
| --- | --- |
| `projects` | Brief text, status, health score, `brief_state` JSONB, client token |
| `sessions` | `session_id → email`, so a claimed session keeps its identity before it owns a brief |
| `accounts` | Display names, independent of workspace state |
| `analysis_events` | Per-attempt engine, model, latency, validation outcome |
| `otp_codes` | Code, expiry, attempt counter — serverless instances share no memory |

### Authentication — Brevo OTP with a safe switch

Codes are six digits, hashed-at-rest by table row, single-use, expire in minutes, rate-limited per email, and capped at five attempts. Brevo delivers them; without `BREVO_API_KEY` the code is returned as `dev_code` and the flow is fully testable offline.

Two details worth calling out:

- **Wrong code is `400`, never `401`.** A mistyped digit is a validation error, not an authentication failure. Only a missing or malformed session can produce `401`, so no client-side interceptor is tempted to nuke a valid session.
- **Account switching is pre-flighted.** `POST /api/auth/verify-otp` accepts `claim: false`, which validates the code without touching the caller's session or consuming the code. The frontend verifies first, and only tears down the current workspace after a `200`. Previously a typo in someone else's email signed you out of your own account.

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
- httpx ≥ 0.27 (async clients for Groq, Gemini, Brevo)
- asyncpg ≥ 0.29 (connection pool, JSONB round-trips)
- python-dotenv

**Services**

- Neon PostgreSQL (serverless Postgres, JSONB state)
- Groq (`openai/gpt-oss-20b`) — primary inference
- Google Gemini (`gemini-3.5-flash-lite`) — capacity and failover pipeline
- Brevo — transactional OTP email
- Vercel — frontend (Vite) and backend (Python function) hosting

---

## Environment Variables

### Backend — `backend/.env`

| Key | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | No | Neon/Postgres DSN. Empty → in-memory repository (demo mode, data resets on restart). |
| `GROQ_API_KEY` | No | Primary inference key. Empty → Gemini, then the deterministic rules engine. |
| `GROQ_MODEL` | No | Groq model id. Default `openai/gpt-oss-20b`. |
| `GROQ_FALLBACK_MODEL` | No | Secondary Groq candidate id, used only if the primary id is retired. |
| `GEMINI_API_KEY` | No | Fallback pipeline key. `GOOGLE_API_KEY` is accepted as an alias. |
| `GEN_MODEL_FLASH` | No | Gemini model id. Default `gemini-3.5-flash-lite`. |
| `BREVO_API_KEY` | No | OTP delivery. Empty → mock channel returning `dev_code`. |
| `BREVO_SENDER_EMAIL` | No | Verified Brevo sender. Default `no-reply@briefready.app`. |
| `BREVO_SENDER_NAME` | No | Sender display name. Default `BriefReady`. |
| `OTP_DEV_MODE` | No | `true` returns the code to the client for local testing. Default `true`. |
| `SEED_DEMO` | No | `true` seeds demo briefs at startup. Default `false`; demo data is opt-in via `POST /api/projects/demo`. |
| `RUN_SCHEMA_INIT` | No | `true` applies `schema.sql` on startup. Set `false` on Vercel and apply the schema once with `psql`. |
| `CORS_ORIGINS` | No | Comma-separated allowlist. Localhost on any port is always allowed by regex. |
| `ENVIRONMENT` | No | `development` or `production`. In production a failed DB connection is fatal instead of falling back to memory. |

### Frontend — `frontend/.env`

| Key | Required | Description |
| --- | --- | --- |
| `VITE_API_URL` | No | API origin. Leave empty in development; the Vite proxy forwards `/api` to `127.0.0.1:8000`. Set to the deployed backend origin in production. |
| `VITE_PUBLIC_APP_URL` | No | Public origin used to build client Q&A links. Empty → the current browser origin, which only works locally. |

> Never commit `.env`. Only `.env.example` belongs in the repository, and it contains keys with empty values — no secrets.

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

1. Paste a vague brief on `/dashboard` → **New brief**.
2. Run the analysis. Without `GROQ_API_KEY`, the deterministic engine returns a fully typed extraction.
3. Open the workspace, click **Generate link**, and open `/q/:token` in an incognito window.
4. Answer the questions and submit. The dashboard health score moves.
5. Claim the workspace with an email; with `OTP_DEV_MODE=true` the six-digit code is shown in the UI.

### 4. Production notes

- Apply the schema once against Neon: `psql "$DATABASE_URL" -f backend/schema.sql`, then set `RUN_SCHEMA_INIT=false`.
- Set `ENVIRONMENT=production` so a database outage fails loudly instead of silently serving an empty in-memory workspace.
- Deploy `backend/` and `frontend/` as two Vercel projects. `backend/vercel.json` pins the FastAPI entrypoint, region, and a 60-second function budget; `frontend/vercel.json` adds the SPA rewrite so `/q/:token` deep links resolve.

---

## API Surface

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service, database, engine, and OTP channel state |
| `GET` | `/api/telemetry` | Public aggregates: engine mix, latency, validation failure rate |
| `POST` | `/api/auth/request-otp` | Send a six-digit code (rate-limited per email) |
| `POST` | `/api/auth/verify-otp` | Validate a code; `claim: false` pre-flights without touching the session |
| `POST` | `/api/auth/signout` | Drop the session cookie |
| `POST` | `/api/auth/name` | Save a display name |
| `GET` | `/api/auth/me` | Current session identity |
| `GET` | `/api/projects` | List the session's briefs |
| `POST` | `/api/projects` | Create a brief |
| `POST` | `/api/projects/demo` | Load demo briefs into an empty workspace |
| `GET` `PATCH` `DELETE` | `/api/projects/{id}` | Read, edit, or delete a brief |
| `POST` | `/api/projects/{id}/analyze` | Run the dual-engine extraction |
| `POST` | `/api/projects/{id}/share` | Mint or rotate the client Q&A token |
| `POST` | `/api/projects/{id}/accept` \| `/decline` | Record the signability decision |
| `GET` | `/api/public/{token}` | Client-facing brief and open questions (no auth) |
| `POST` | `/api/public/{token}/answers` | Submit client answers (no auth) |

---

## Design Principles

1. **The model is not trusted with shape.** Pydantic validates every response; a repair pass is cheaper than a crashed UI.
2. **Failover is invisible, degradation is labelled.** Users never see a provider error, but they always know which engine answered.
3. **Capacity is a routing input.** The cheapest, fastest path is chosen before the request is sent, not after it fails.
4. **A wrong code must never cost you your work.** Validation happens before any session mutation.
5. **Every gap becomes a question the client can answer.** A finding that cannot be phrased as a one-message question is not actionable, so it is not a finding.

---

## License

Built for the hackathon sprint. Source is provided as-is for review and demonstration.
