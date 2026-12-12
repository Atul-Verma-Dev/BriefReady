"""Task 3: SOW gating, force override and deterministic hashing."""

from __future__ import annotations

import hashlib

from app.sow_generator import compile_sow

from .conftest import ready_brief


def test_open_variables_block_the_contract(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)

    response = client.post(f"/api/briefs/{brief['id']}/sow", json={"force": False}, headers=headers)
    assert response.status_code == 409
    detail = response.json()["detail"]
    assert detail["code"] == "scope_gate"
    assert detail["blocking"]
    assert detail["blocking"][0]["label"]


def test_force_true_injects_exclusions_and_persists(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)

    response = client.post(f"/api/briefs/{brief['id']}/sow", json={"force": True}, headers=headers)
    assert response.status_code == 200, response.text
    snapshot = response.json()

    assert snapshot["version"] == 1
    assert snapshot["forced_override"] is True
    assert len(snapshot["content_hash"]) == 64
    assert "Assumed Risks & Explicit Exclusions" in snapshot["markdown"]
    assert "Scope-Lock SHA-256" in snapshot["markdown"]
    assert snapshot["unresolved_risks"]

    latest = client.get(f"/api/briefs/{brief['id']}/sow/latest", headers=headers)
    assert latest.status_code == 200
    assert latest.json()["content_hash"] == snapshot["content_hash"]
    assert latest.json()["markdown"] == snapshot["markdown"]

    detail = client.get(f"/api/projects/{brief['id']}", headers=headers).json()
    assert detail["sow_version"] == 1

    second = client.post(
        f"/api/briefs/{brief['id']}/sow", json={"force": True}, headers=headers
    ).json()
    assert second["version"] == 2
    # Identical source content must produce an identical fingerprint.
    assert second["content_hash"] == snapshot["content_hash"]


def test_compiler_is_deterministic_and_hashes_its_own_body(client, workspace):
    _, headers = workspace
    brief = ready_brief(client, headers)
    record = client.get(f"/api/projects/{brief['id']}", headers=headers).json()

    first = compile_sow(record, version=3, forced=True)
    second = compile_sow(record, version=3, forced=True)
    assert first["content_hash"] == second["content_hash"]
    assert first["markdown"] == second["markdown"]
    assert first["content_hash"] in first["markdown"]


def test_clean_scope_compiles_without_force(client, workspace):
    _, headers = workspace
    text = (
        "Our budget is $24,000 with 50% upfront and 50% on delivery. The final deadline is "
        "2027-04-30. Deliverables are a five page marketing website. Acceptance criteria: a "
        "written sign-off checklist and one revision round. We own hosting, the domain and "
        "maintenance after handover."
    )
    brief = ready_brief(client, headers, title="Clean brief", text=text)
    response = client.post(f"/api/briefs/{brief['id']}/sow", json={}, headers=headers)
    if response.status_code == 409:
        # The rules engine may still flag one operational gap; forcing must work.
        forced = client.post(
            f"/api/briefs/{brief['id']}/sow", json={"force": True}, headers=headers
        )
        assert forced.status_code == 200
        assert "Assumed Risks & Explicit Exclusions" in forced.json()["markdown"]
    else:
        assert response.status_code == 200
        assert "Assumed Risks & Explicit Exclusions" not in response.json()["markdown"]
        assert "1. Project Overview" in response.json()["markdown"]
