from copy import deepcopy

import pytest

from release.image_security import evaluate

COMMIT = "a" * 40
IMAGE = "sha256:" + "b" * 64
SBOM = {"bomFormat": "CycloneDX", "components": [{"name": "example"}]}
SCAN = {"matches": [], "descriptor": {"version": "test", "db": {"status": {"valid": True}}}, "source": {"type": "image", "target": {"imageID": IMAGE}}}


def test_clean_scan_never_authorizes_production():
    result = evaluate(SCAN, SBOM, COMMIT, IMAGE, "private-api")
    assert result["policy_passed"]
    assert not result["production_authorized"]
    assert result["human_security_review_required"]


@pytest.mark.parametrize("severity", ["High", "Critical"])
def test_findings_block_even_without_fix(severity):
    scan = deepcopy(SCAN)
    scan["matches"] = [{"vulnerability": {"severity": severity, "fix": {"state": "not-fixed"}}}]
    assert not evaluate(scan, SBOM, COMMIT, IMAGE, "private-functions")["policy_passed"]


@pytest.mark.parametrize("scan,sbom", [
    ({}, SBOM),
    (SCAN, {}),
    (SCAN, {"bomFormat": "CycloneDX", "components": []}),
    (dict(SCAN, source={"type": "image", "target": {"imageID": "sha256:" + "c" * 64}}), SBOM),
    (dict(SCAN, descriptor={}), SBOM),
])
def test_missing_or_mismatched_evidence_fails(scan, sbom):
    with pytest.raises(ValueError):
        evaluate(scan, sbom, COMMIT, IMAGE, "synthetic-api")


@pytest.mark.parametrize("role", ["private-api", "private-functions", "synthetic-api"])
def test_unknown_severity_alone_blocks_image_policy(role):
    scan = deepcopy(SCAN)
    scan["matches"] = [{"vulnerability": {"severity": "Unknown"}}]
    receipt = evaluate(scan, SBOM, COMMIT, IMAGE, role)
    assert receipt["unknown_severity_review_required"]
    assert not receipt["policy_passed"]


@pytest.mark.parametrize("patch", [
    {"ignoredMatches": [{"reason": "ignored"}]},
    {"descriptor": {"version": "test"}},
    {"descriptor": {"version": "test", "db": {"status": {"valid": False}}}},
    {"descriptor": {"version": "test", "db": {"status": {"valid": 1}}}},
])
def test_image_gate_rejects_unverified_scans(patch):
    with pytest.raises(ValueError):
        evaluate({**SCAN, **patch}, SBOM, COMMIT, IMAGE, "private-api")
