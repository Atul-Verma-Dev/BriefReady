from __future__ import annotations

from fastapi import APIRouter, Query, Response

from ..samples import get_sample, pick_sample, sample_count

router = APIRouter()


@router.get("/brief")
async def sample_brief(
    response: Response,
    exclude_id: str | None = Query(
        default=None,
        max_length=80,
        description="The id of the previously loaded sample. It is never returned twice in a row.",
    ),
    exclude_ids: str | None = Query(
        default=None,
        max_length=800,
        description=(
            "Comma-separated ids the client has already seen. Samples outside this set are "
            "preferred; a full cycle resets without repeating the last id."
        ),
    ),
) -> dict:
    """Five distinct messy briefs, picked at random and never repeated back-to-back."""
    # A sample brief must never be served from a browser or edge cache.
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    sample = pick_sample(exclude_id=exclude_id, exclude_ids=exclude_ids)
    sample["total_samples"] = sample_count()
    sample["total"] = sample_count()
    return sample


@router.get("/brief/{sample_id}")
async def sample_brief_by_id(sample_id: str) -> dict:
    sample = get_sample(sample_id)
    if not sample:
        return {"detail": "Unknown sample id."}
    return sample
