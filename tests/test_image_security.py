from copy import deepcopy

import pytest

from release.image_security import evaluate

COMMIT = "a" * 40
IMAGE = "sha256:" + "b" * 64
SBOM = {"bomFormat": "CycloneDX", "components": [{"name": "example"}]}
SCAN = {"matches": [], "descriptor": {"version": "test"}, "source": {"type": "image", "target": {"imageID": IMAGE}}}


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
