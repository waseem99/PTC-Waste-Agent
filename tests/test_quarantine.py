"""Quarantined custom runtime cannot become a polling client by changing settings."""
from pathlib import Path

import pytest

from functions import function_app
from qa.security_triage import triage


@pytest.mark.parametrize("mode", ["disabled", "private-dev", "mock"])
def test_baked_hold_precedes_all_connectors(monkeypatch, mode):
    monkeypatch.setattr(function_app, "CUSTOM_REVIEW_ONLY", True)
    monkeypatch.setenv("APP_MODE", "private-dev" if mode == "private-dev" else "synthetic")
    monkeypatch.setenv("CONNECTOR_MODE", mode)
    monkeypatch.setenv("CUSTOM_REVIEW_ONLY", "false")
    monkeypatch.setenv("AzureWebJobs.poll.Disabled", "false")
    assert function_app.run_poll() == {"status":"disabled", "mode":"not_live"}
    assert function_app.foundation_health(None).status_code == 503
    assert function_app.poll(None) is None
    assert "CUSTOM_REVIEW_ONLY = True" in Path("Dockerfile.functions-private-dev").read_text()


def test_unknown_is_reviewed_and_not_reported_as_high():
    report = triage({"matches":[dict(vulnerability={"id":"example","severity":"Unknown"},
                      artifact={"name":"sample","version":"1","type":"deb"})]})
    assert report["high_critical_matches"] == 0
    assert report["blocking_matches"] == report["by_severity"]["Unknown"] == 1


def test_custom_packages_must_be_covered_by_feed_and_inventory():
    from release.managed_release_gate import verify_custom_inventory
    scan = {"distro":{"name":"debian","version":"12"},
            "descriptor":{"db":{"providers":{"debian":{"captured":"2026-01-01"}}}}}
    sbom = {"components":[{"name":"liba","version":"1:2","purl":"pkg:deb/debian/liba@1%3A2"}]}
    assert verify_custom_inventory(scan,sbom,"liba\t1:2\n")["installed_deb_packages"] == 1
    for inventory in ("", "liba\t1", "liba\t1:2\nlibb\t2", "liba"):
        with pytest.raises(ValueError):
            verify_custom_inventory(scan, sbom, inventory)
    scan["descriptor"]["db"]["providers"].clear()
    with pytest.raises(ValueError):
        verify_custom_inventory(scan, sbom, "liba\t1:2")
