from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException

from ..config import settings
from ..deps import get_repository, get_session_id
from ..models import (
    AuthMe,
    NameUpdate,
    NameUpdated,
    OtpRequest,
    OtpSent,
    OtpVerified,
    OtpVerify,
)
from ..otp import OTP_TTL_SECONDS, OtpError, request_code, verify_code

logger = logging.getLogger(__name__)
router = APIRouter()

# In-process claim map. Projects persist the email in PostgreSQL; this map keeps
# the current session's answer available even before it owns a project.
SESSION_EMAILS: dict[str, str] = {}


@router.post("/request-otp", response_model=OtpSent)
async def request_otp(payload: OtpRequest, session_id: str = Depends(get_session_id)) -> OtpSent:
    email = str(payload.email)
    try:
        code, channel = await request_code(email)
    except OtpError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    logger.info("OTP issued for %s via %s (session %s)", email, channel, session_id[:8])
    return OtpSent(
        sent=True,
        channel=channel,
        dev_code=code if settings.otp_dev_mode else None,
        expires_in=OTP_TTL_SECONDS,
    )


@router.post("/verify-otp", response_model=OtpVerified)
async def verify_otp(
    payload: OtpVerify,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> OtpVerified:
    email = str(payload.email)
    try:
        verify_code(email, payload.code)
    except OtpError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    SESSION_EMAILS[session_id] = email
    await repo.set_session_email(session_id, email)
    claimed = await repo.attach_email(session_id, email)
    logger.info("Session %s claimed by %s (%s projects)", session_id[:8], email, claimed)
    return OtpVerified(email=email, claimed_projects=claimed)


@router.post("/name", response_model=NameUpdated)
async def save_name(
    payload: NameUpdate,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> NameUpdated:
    email = SESSION_EMAILS.get(session_id) or await repo.email_for_session(session_id)
    if not email:
        raise HTTPException(
            status_code=409,
            detail="Claim this workspace with an email before adding a display name.",
        )
    name = " ".join(payload.name.split()).strip()[:80]
    await repo.save_name_for_email(email, name)
    await repo.attach_name(session_id, name)
    logger.info("Session %s display name set to %s", session_id[:8], name)
    return NameUpdated(name=name, email=email)


@router.get("/me", response_model=AuthMe)
async def me(session_id: str = Depends(get_session_id), repo=Depends(get_repository)) -> AuthMe:
    email = SESSION_EMAILS.get(session_id) or await repo.email_for_session(session_id)
    if email:
        SESSION_EMAILS[session_id] = email
    name = None
    if email:
        name = await repo.name_for_email(email) or await repo.name_for_session(session_id)
    return AuthMe(session_id=session_id, email=email, name=name)
