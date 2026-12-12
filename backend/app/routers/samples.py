from __future__ import annotations

from fastapi import APIRouter, Query

from ..samples import get_sample, pick_sample, sample_count

router = APIRouter()


@router.get("/brief")
async def sample_brief(
    exclude_id: str | None = Query(
        default=None,
        max_length=80,
        description="The id of the previously loaded sample. It is never returned twice in a row.",
    ),
) -> dict:
    """Five distinct messy briefs, picked at random and never repeated back-to-back."""
    sample = pick_sample(exclude_id)
    sample["total"] = sample_count()
    return sample


@router.get("/brief/{sample_id}")
async def sample_brief_by_id(sample_id: str) -> dict:
    sample = get_sample(sample_id)
    if not sample:
        return {"detail": "Unknown sample id."}
    return sample
