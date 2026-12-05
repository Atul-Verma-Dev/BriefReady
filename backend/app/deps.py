from __future__ import annotations

from uuid import UUID

from fastapi import Header, HTTPException, Request


async def get_session_id(
    request: Request,
    x_session_id: str | None = Header(default=None, alias="X-Session-Id"),
) -> str:
    raw = x_session_id or request.cookies.get("br_session")
    if not raw:
        raise HTTPException(
            status_code=401,
            detail="A BriefReady session is required. Refresh the app to create one.",
        )
    try:
        return str(UUID(str(raw).strip()))
    except (ValueError, AttributeError) as exc:
        raise HTTPException(
            status_code=401,
            detail="Your BriefReady session is malformed. Refresh the app.",
        ) from exc


def get_repository(request: Request):
    repo = getattr(request.app.state, "repo", None)
    if repo is None:
        raise HTTPException(status_code=503, detail="The project repository is not ready.")
    return repo
