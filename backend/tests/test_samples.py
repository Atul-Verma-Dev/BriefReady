"""Sample bank rotation: multi-id exclusion, cycle reset and no-store headers."""

from __future__ import annotations

from app.samples import SAMPLES


def _ids() -> list[str]:
    return [sample["id"] for sample in SAMPLES]


def test_exclude_ids_returns_the_only_unseen_sample(client):
    ids = _ids()
    params = {"exclude_ids": ",".join(ids[:-1])}
    for _ in range(20):
        response = client.get("/api/samples/brief", params=params)
        assert response.status_code == 200
        payload = response.json()
        assert payload["id"] == ids[-1]
        assert payload["total_samples"] == len(ids)


def test_full_exclusion_resets_and_never_returns_the_last_id(client):
    ids = _ids()
    last = ids[-1]
    for _ in range(40):
        response = client.get("/api/samples/brief", params={"exclude_ids": ",".join(ids)})
        assert response.status_code == 200
        payload = response.json()
        assert payload["id"] != last
        assert payload["id"] in ids


def test_full_exclusion_falls_back_to_the_single_exclude_id(client):
    ids = _ids()
    params = {"exclude_ids": ",".join(ids[:-2]), "exclude_id": ids[-1]}
    for _ in range(20):
        payload = client.get("/api/samples/brief", params=params).json()
        assert payload["id"] != ids[-1]


def test_no_query_params_is_random_and_uncached(client):
    ids = _ids()
    seen: set[str] = set()
    for _ in range(30):
        response = client.get("/api/samples/brief")
        assert response.status_code == 200
        cache_control = response.headers["cache-control"]
        assert "no-store" in cache_control
        assert "no-cache" in cache_control
        assert response.headers["pragma"] == "no-cache"
        seen.add(response.json()["id"])

    # A pinned index 0 would score 1; random picks touch several samples.
    assert len(seen) >= 2
    assert seen <= set(ids)


def test_blank_exclude_ids_is_ignored(client):
    response = client.get("/api/samples/brief", params={"exclude_ids": " , "})
    assert response.status_code == 200
    assert response.json()["brief_text"]
