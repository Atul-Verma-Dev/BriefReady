from __future__ import annotations

import logging
import secrets
import time

import httpx

from .config import settings

logger = logging.getLogger(__name__)

OTP_TTL_SECONDS = 600
MAX_ATTEMPTS = 5
RESEND_COOLDOWN_SECONDS = 15

_OTP_STORE: dict[str, dict[str, object]] = {}
_LAST_SENT: dict[str, float] = {}


class OtpError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class OtpRateLimited(OtpError):
    def __init__(self, message: str) -> None:
        super().__init__(message, 429)


class OtpDeliveryError(OtpError):
    def __init__(self, message: str) -> None:
        super().__init__(message, 502)


def _email_html(code: str) -> str:
    return f"""
    <div style="background:#05060b;padding:40px 20px;font-family:Inter,Arial,sans-serif;color:#e7e9f2">
      <div style="max-width:480px;margin:0 auto;background:#0b0e17;border:1px solid #222941;border-radius:20px;padding:32px">
        <p style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#8b93ad;margin:0 0 12px">
          BriefReady
        </p>
        <h1 style="font-size:22px;margin:0 0 12px;color:#ffffff">Claim your workspace</h1>
        <p style="font-size:14px;line-height:1.6;color:#b9bfd3;margin:0 0 24px">
          Enter this code to link your briefs to your email. It expires in 10 minutes.
        </p>
        <div style="font-size:32px;letter-spacing:12px;font-weight:600;color:#ffffff;background:#121628;border:1px solid #2b3350;border-radius:14px;padding:18px;text-align:center">
          {code}
        </div>
        <p style="font-size:12px;line-height:1.6;color:#5d6684;margin:24px 0 0">
          If you did not request this, you can safely ignore the email. No password was created.
        </p>
      </div>
    </div>
    """


async def _send_with_brevo(email: str, code: str) -> bool:
    if not settings.brevo_api_key:
        return False
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={
                    "api-key": settings.brevo_api_key,
                    "accept": "application/json",
                    "content-type": "application/json",
                },
                json={
                    "sender": {
                        "name": settings.brevo_sender_name,
                        "email": settings.brevo_sender_email,
                    },
                    "to": [{"email": email}],
                    "subject": f"Your BriefReady code: {code}",
                    "htmlContent": _email_html(code),
                },
            )
        if response.status_code >= 400:
            logger.warning("Brevo rejected the OTP email: HTTP %s", response.status_code)
            return False
        return True
    except Exception as exc:  # noqa: BLE001 - fallback is intentional in dev
        logger.warning("Brevo OTP delivery failed: %s", exc)
        return False


async def request_code(email: str) -> tuple[str, str]:
    normalised = email.strip().lower()
    now = time.time()
    last = _LAST_SENT.get(normalised, 0.0)
    if now - last < RESEND_COOLDOWN_SECONDS:
        wait = int(RESEND_COOLDOWN_SECONDS - (now - last)) + 1
        raise OtpRateLimited(f"A code was just sent. Try again in {wait}s.")

    code = f"{secrets.randbelow(1_000_000):06d}"
    _OTP_STORE[normalised] = {
        "code": code,
        "expires_at": now + OTP_TTL_SECONDS,
        "attempts": 0,
    }
    _LAST_SENT[normalised] = now

    delivered = await _send_with_brevo(normalised, code)
    if delivered:
        return code, "brevo"

    if settings.otp_dev_mode:
        logger.info("Development OTP for %s: %s", normalised, code)
        return code, "mock"

    raise OtpDeliveryError(
        "Brevo is not configured. Set BREVO_API_KEY or OTP_DEV_MODE=true for local testing."
    )


def verify_code(email: str, code: str) -> None:
    normalised = email.strip().lower()
    entry = _OTP_STORE.get(normalised)
    if not entry:
        raise OtpError("Request a fresh verification code.")

    if time.time() > float(entry["expires_at"]):
        _OTP_STORE.pop(normalised, None)
        raise OtpError("That code has expired. Request a new one.")

    if int(entry["attempts"]) >= MAX_ATTEMPTS:
        _OTP_STORE.pop(normalised, None)
        raise OtpError("Too many failed attempts. Request a new code.", 429)

    if not secrets.compare_digest(str(entry["code"]), str(code)):
        entry["attempts"] = int(entry["attempts"]) + 1
        remaining = MAX_ATTEMPTS - int(entry["attempts"])
        raise OtpError(f"That code is incorrect. {remaining} attempt(s) remaining.")

    _OTP_STORE.pop(normalised, None)
