# 🛡️ BriefReady: Round 2 Build Blueprint

> **A B2B risk-mitigation CRM for freelancers and agencies.** BriefReady turns a dangerously vague client request into a defensible scope—parsed, risk-priced, and clarified before anything is signed.

---

## 🎯 Round 2 Objective: The Closed-Loop MVP

For the Round 2 submission, we are building a fully functional, end-to-end scoping workspace. A judge must be able to land on the page anonymously, parse a vague brief, generate a client Q&A link, simulate the client answering it, and watch the dashboard update in real-time. Finally, they will claim their session via OTP.

### 🔄 The Exact Evaluation Flow (What We Are Building)

1. **Frictionless Entry:** User lands on the app. A UUID cookie drops instantly. No login wall.
2. **The Ingestion:** User pastes a vague client email. Zero-latency frontend Regex instantly highlights toxic buzzwords in red (e.g., "ASAP", "simple clone").
3. **The Extraction:** FastAPI sends the text to Groq. Pydantic strictly forces the LLM to return a rigid JSON schema categorizing the text into *Confirmed*, *Unclear*, and *Missing* arrays.
4. **The Split-Screen UI:** The React frontend maps the JSON into an interactive checklist and calculates the "Scope Health" thermometer gauge based on missing vs. confirmed variables.
5. **The Magic Q&A Loop:** User clicks "Generate Link". A unique, mobile-friendly UUID routing link (`/q/[id]`) is created.
6. **Dynamic Syncing (The "Wow" Factor):** The user opens the link in an incognito window, answers the missing questions, and submits. The Neon PostgreSQL database updates the JSONB state, and the freelancer's dashboard dynamically syncs to show the newly confirmed items.
7. **Session Claim:** The user enters their email to receive a Brevo-powered OTP, permanently linking the UUID session to their new CRM account.

---

## 🛠️ Technology Stack & Implementation

* **Frontend:** **React + Vite** (Tailwind CSS, Framer Motion for UI polish). Handles local state math for Scope Health and Regex text highlighting.
* **Backend:** **FastAPI + Python**.
* **AI Extraction:** **Groq API (`openai/gpt-oss-20b`)** with a **Gemini (`gemini-3.5-flash-lite`)** fallback pipeline and a deterministic local analyst as the last resort.
* **Data Validation:** **Pydantic** (Crucial: prevents React crashes by catching AI hallucinations on the backend before they reach the UI).
* **Database:** **Neon PostgreSQL**. Using a single `projects` table with a `brief_state` **JSONB** column to allow rapid iterations without complex schema migrations during the 72-hour sprint.
* **Authentication:** **Brevo API** for lightweight email OTP delivery.
* **AI Development Assistant:** **Freebuff** (Utilized for rapid React component generation and FastAPI boilerplate, maximizing output during the sprint).

---

## 📋 Round 2 Development Checklist

* \[ \] **Setup:** Spin up Vite frontend, FastAPI backend, and Neon PostgreSQL DB.
* \[ \] **Auth Layer:** Implement UUID cookie dropping and Brevo OTP `/verify` routes.
* \[ \] **AI Pipeline:** Write the Pydantic schemas and connect the Groq API endpoint.
* \[ \] **Frontend Core:** Build the split-screen layout, Regex highlighting script, and Scope Health math.
* \[ \] **Client Loop:** Build the `/q/:id` dynamic route for the client-facing form.
* \[ \] **DB Sync:** Write raw SQL queries to dump and update the Pydantic JSON into the Neon JSONB column.
* \[ \] **Integration:** Tie the frontend client submission to the backend database update.
