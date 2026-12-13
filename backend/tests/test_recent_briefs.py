"""Recent briefs: last_opened_at is created, returned and touchable by the owner."""

from __future__ import annotations

import asyncio

from .conftest import create_brief


def test_create_sets_last_opened_at(client, workspace):
    _, headers = workspace
    brief = create_brief(client, headers)
    assert brief["last_opened_at"], "a new brief must rank first on every device"


def test_list_projects_includes_last_opened_at(client, workspace):
    _, headers = workspace
    create_brief(client, headers, title="First")
    create_brief(client, headers, title="Second")

    response = client.get("/api/projects", headers=headers)
    assert response.status_code == 200
    projects = response.json()["projects"]
    assert len(projects) == 2
    for project in projects:
        assert "last_opened_at" in project
        assert project["last_opened_at"], "every listed brief carries its open stamp"


def test_get_project_includes_last_opened_at(client, workspace):
    _, headers = workspace
    brief = create_brief(client, headers)

    response = client.get(f"/api/projects/{brief['id']}", headers=headers)
    assert response.status_code == 200
    assert response.json()["last_opened_at"] == brief["last_opened_at"]

    fetched = client.get(f"/api/briefs/{brief['id']}", headers=headers)
    assert fetched.status_code == 200
    assert "last_opened_at" in fetched.json()


def test_open_updates_last_opened_at(client, workspace):
    _, headers = workspace
    brief = create_brief(client, headers)

    # Age the stamp so the update is visible, not a same-millisecond tie.
    stale = "2000-01-01T00:00:00+00:00"
    asyncio.run(client.app.state.repo.touch_opened(brief["id"]))
    record = asyncio.run(client.app.state.repo.get(brief["id"]))
    record["last_opened_at"] = stale
    asyncio.run(client.app.state.repo.create(record))

    response = client.post(f"/api/projects/{brief['id']}/open", headers=headers)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["id"] == brief["id"]
    assert payload["last_opened_at"] != stale

    stored = asyncio.run(client.app.state.repo.get(brief["id"]))
    assert stored["last_opened_at"] == payload["last_opened_at"]
    # Touching a brief never rewrites the rest of the row.
    assert stored["updated_at"] == record["updated_at"]


def test_open_rejects_a_different_owner(client, workspace):
    _, headers = workspace
    brief = create_brief(client, headers)

    response = client.post(f"/api/projects/{brief['id']}/open", headers={"X-Session-Id": "11111111-1111-1111-1111-111111111111"})
    assert response.status_code == 404


def test_open_unknown_brief_is_404(client, workspace):
    _, headers = workspace
    response = client.post(
        "/api/projects/22222222-2222-2222-2222-222222222222/open", headers=headers
    )
    assert response.status_code == 404
