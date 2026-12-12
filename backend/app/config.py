from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str) -> list[str]:
    raw = os.getenv(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    app_name: str
    version: str
    environment: str
    database_url: str | None
    groq_api_key: str | None
    groq_model: str
    groq_fallback_model: str
    gemini_api_key: str | None
    gemini_model: str
    embedding_model: str | None
    brevo_api_key: str | None
    brevo_sender_email: str
    brevo_sender_name: str
    otp_dev_mode: bool
    seed_demo: bool
    run_schema_init: bool
    cors_origins: list[str]


def load_settings() -> Settings:
    return Settings(
        app_name="BriefReady API",
        version="1.0.0",
        environment=os.getenv("ENVIRONMENT", "development"),
        database_url=(os.getenv("DATABASE_URL") or "").strip() or None,
        groq_api_key=(os.getenv("GROQ_API_KEY") or "").strip() or None,
        groq_model=os.getenv("GROQ_MODEL", "openai/gpt-oss-20b").strip(),
        groq_fallback_model=os.getenv("GROQ_FALLBACK_MODEL", "llama-3.3-70b-versatile").strip(),
        # Second inference pipeline. Either env name works; GOOGLE_API_KEY is what the
        # Gemini console gives you, GEMINI_API_KEY is the more explicit alias.
        gemini_api_key=(
            (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip() or None
        ),
        gemini_model=(
            os.getenv("GEN_MODEL_FLASH", "gemini-3.5-flash-lite").strip()
            or "gemini-3.5-flash-lite"
        ),
        # Never hardcode the embedding model: the exact id lives in the env file
        # (GEN_MODEL_EMBEDDING). Missing → risk memory fails open as unavailable.
        embedding_model=(os.getenv("GEN_MODEL_EMBEDDING") or "").strip() or None,
        brevo_api_key=(os.getenv("BREVO_API_KEY") or "").strip() or None,
        brevo_sender_email=os.getenv("BREVO_SENDER_EMAIL", "no-reply@briefready.app").strip(),
        brevo_sender_name=os.getenv("BREVO_SENDER_NAME", "BriefReady").strip(),
        otp_dev_mode=env_bool("OTP_DEV_MODE", True),
        # Empty workspaces by default: demo briefs are opt-in (POST /api/projects/demo).
        seed_demo=env_bool("SEED_DEMO", False),
        # On Vercel the schema is applied manually with psql once; running
        # schema.sql from a read-only function bundle is wasted cold-start time.
        run_schema_init=env_bool("RUN_SCHEMA_INIT", True),
        cors_origins=env_list(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
        ),
    )


settings = load_settings()
