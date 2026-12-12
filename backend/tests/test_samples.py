"""Task 2: the sample bank rotates and never repeats back-to-back."""

from __future__ import annotations


def test_sample_never_returns_the_excluded_id(client):
    previous = None
    seen: set[str] = set()
    for _ in range(40):
        params = {"exclude_id": previous} if previous else {}
        response = client.get("/api/samples/brief", params=params)
        assert response.status_code == 200
        sample = response.json()
        assert sample["id"] != previous
        assert sample["brief_text"] and sample["title"]
        seen.add(sample["id"])
        previous = sample["id"]

    assert 2 <= len(seen) <= 5


def test_sample_bank_has_five_distinct_briefs(client):
    collected: dict[str, str] = {}
    exclude = None
    for _ in range(200):
        sample = client.get("/api/samples/brief", params={"exclude_id": exclude or ""}).json()
        collected[sample["id"]] = sample["brief_text"]
        exclude = sample["id"]
        if len(collected) == 5:
            break

    assert len(collected) == 5
    assert len(set(collected.values())) == 5


def test_sample_endpoint_ignores_an_unknown_exclude_id(client):
    response = client.get("/api/samples/brief", params={"exclude_id": "sample-does-not-exist"})
    assert response.status_code == 200
    assert response.json()["brief_text"]
