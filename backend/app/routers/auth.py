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
async def request_otp(
    payload: OtpRequest,
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> OtpSent:
    email = str(payload.email)
    try:
        code, channel = await request_code(repo, email)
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
        await verify_code(repo, email, payload.code, consume=payload.claim)
    except OtpError as exc:
        # A wrong, expired or burnt code is a validation failure on the submitted
        # value — never an authentication failure of the live session. Keeping
        # this in the 4xx validation family (400, or 429 once attempts run out)
        # stops clients from tearing down a perfectly valid signed-in session.
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    if not payload.claim:
        # Pre-flight only: the code is good, but the caller keeps its session and
        # the code stays usable for the real claim that follows.
        logger.info("OTP pre-flight passed for %s (session %s)", email, session_id[:8])
        return OtpVerified(email=email, claimed_projects=0, total_projects=0)

    SESSION_EMAILS[session_id] = email
    await repo.set_session_email(session_id, email)
    # Merge, never replace: the anonymous session's briefs join the account and the
    # account's existing history stays intact (the read path unions both).
    claimed = await repo.claim_email(session_id, email)
    # Risk memory follows the identity: embeddings indexed while the workspace was
    # anonymous belong to this verified account from now on.
    try:
        await repo.reassign_embeddings(session_id, email.strip().lower())
    except Exception as exc:  # noqa: BLE001 - vector memory is never required to sign in
        logger.warning("Could not move risk memory to %s: %s", email, exc)
    merged = await repo.list_for_workspace(session_id, email)
    logger.info(
        "Session %s claimed by %s (%s newly merged, %s total)",
        session_id[:8],
        email,
        claimed,
        len(merged),
    )
    return OtpVerified(
        email=email,
        claimed_projects=claimed,
        total_projects=len(merged),
    )


@router.post("/signout")
async def sign_out(
    session_id: str = Depends(get_session_id),
    repo=Depends(get_repository),
) -> dict:
    """Detach the authenticated identity from this session.

    Projects are never deleted; the anonymous session simply becomes unclaimed again
    and the browser drops its UUID cookie so a fresh workspace starts on next load.
    """
    SESSION_EMAILS.pop(session_id, None)
    await repo.clear_session_email(session_id)
    logger.info("Session %s signed out", session_id[:8])
    return {"signed_out": True}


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
