from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .ai import AIRateLimited, AIUnavailable

from .config import settings
from .db import build_repository
from .routers import auth, briefs, projects, public, qa, samples
from .telemetry import telemetry_snapshot

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s :: %(message)s",
)
logger = logging.getLogger("briefready")


@asynccontextmanager
async def lifespan(app: FastAPI):
    repository = await build_repository(
        settings.database_url,
        init_schema=settings.run_schema_init,
        strict=settings.environment == "production",
    )
    app.state.repo = repository
    app.state.repo_kind = getattr(repository, "kind", "unknown")
    logger.info(
        "BriefReady API ready · repository=%s · groq=%s · otp=%s",
        app.state.repo_kind,
        "configured" if settings.groq_api_key else "local-fallback",
        "brevo" if settings.brevo_api_key else "mock",
    )
    yield
    await repository.close()


app = FastAPI(
    title=settings.app_name,
    version=settings.version,
    description="Risk-mitigation CRM for freelancers. Scope parsed, priced and clarified.",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"http://(?:localhost|127\.0\.0\.1)(?::\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AIRateLimited)
async def rate_limited_handler(request: Request, exc: AIRateLimited) -> JSONResponse:
    """Live AI is rate-limited: a retryable 429 with a cooldown, never rules."""
    daily = exc.quota_scope == "day"
    return JSONResponse(
        status_code=429,
        content={
            "detail": str(exc),
            "retry_after_seconds": exc.retry_after,
            "quota_scope": "day" if daily else "minute",
        },
        headers={"Retry-After": str(exc.retry_after)},
    )


@app.exception_handler(AIUnavailable)
async def ai_unavailable_handler(request: Request, exc: AIUnavailable) -> JSONResponse:
    """Every live provider failed: a retryable 503, never a rules result."""
    return JSONResponse(
        status_code=503,
        content={"detail": str(exc), "retry_after_seconds": exc.retry_after},
        headers={"Retry-After": str(exc.retry_after)},
    )


@app.get("/", tags=["meta"])
async def root() -> dict:
    return {
        "service": settings.app_name,
        "version": settings.version,
        "docs": "/api/docs",
    }


@app.get("/api/telemetry", tags=["meta"])
async def telemetry(
    request: Request,
    tz_offset: int = Query(
        0,
        ge=-840,
        le=840,
        description="Browser Date#getTimezoneOffset() in minutes; groups the daily trend into local days.",
    ),
) -> dict:
    """Public, read-only platform metrics. No session, no project content."""
    snapshot = await telemetry_snapshot(
        getattr(request.app.state, "repo", None), tz_offset_minutes=tz_offset
    )
    snapshot["database"] = getattr(request.app.state, "repo_kind", "unknown")
    snapshot["groq_configured"] = bool(settings.groq_api_key)
    return snapshot


@app.get("/api/health", tags=["meta"])
async def health(request: Request) -> dict:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.version,
        "environment": settings.environment,
        "database": getattr(request.app.state, "repo_kind", "unknown"),
        "groq_configured": bool(settings.groq_api_key),
        "groq_model": settings.groq_model,
        "gemini_model": settings.gemini_model,
        "embedding_model": settings.embedding_model,
        "risk_memory": "configured" if (settings.gemini_api_key and settings.embedding_model) else "unavailable",
        "otp_mode": "brevo" if settings.brevo_api_key else "mock",
        "seed_demo": settings.seed_demo,
    }


app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(projects.router, prefix="/api/projects", tags=["projects"])
app.include_router(briefs.router, prefix="/api/briefs", tags=["briefs"])
app.include_router(qa.router, prefix="/api/qa", tags=["client Q&A"])
app.include_router(samples.router, prefix="/api/samples", tags=["samples"])
app.include_router(public.router, prefix="/api/public", tags=["client Q&A"])
app.include_router(
    public.details_router, prefix="/api/projects", tags=["client Q&A"]
)
