"""Test harness: no database, no network, no LLM keys.

The environment is pinned before `app` is imported, so `load_dotenv` cannot pull
the real Neon DSN or a live API key out of `backend/.env`. Every test therefore
runs against the in-memory repository and the deterministic rules engine.
"""

from __future__ import annotations

import os
import uuid

os.environ["ENVIRONMENT"] = "development"
os.environ["DATABASE_URL"] = ""
os.environ["GROQ_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""
os.environ["GOOGLE_API_KEY"] = ""
os.environ["RUN_SCHEMA_INIT"] = "false"
os.environ["SEED_DEMO"] = "false"
os.environ["OTP_DEV_MODE"] = "true"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

BRIEF_TEXT = (
    "We need a simple clone of Rover for dog walkers. Booking flow, profiles, payments "
    "and chat. Budget is flexible but we're thinking exposure and a small fee. Can you "
    "launch by end of week? We'll know it when we see it, and we'd like unlimited "
    "revisions until we're happy."
)


@pytest.fixture()
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def workspace():
    """A fresh anonymous session, so tests never share briefs."""
    session_id = str(uuid.uuid4())
    return session_id, {"X-Session-Id": session_id}


def create_brief(client, headers, *, title="Test brief", text=BRIEF_TEXT) -> dict:
    response = client.post(
        "/api/projects",
        json={"title": title, "client_name": "Client", "brief_text": text},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def analyze(client, headers, brief_id) -> dict:
    response = client.post(f"/api/projects/{brief_id}/analyze", json={}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def ready_brief(client, headers, **kwargs) -> dict:
    brief = create_brief(client, headers, **kwargs)
    return analyze(client, headers, brief["id"])


def raw_record(client, brief_id: str) -> dict:
    """The stored row (with brief_state), not the API projection."""
    import asyncio

    return asyncio.run(client.app.state.repo.get(brief_id))
