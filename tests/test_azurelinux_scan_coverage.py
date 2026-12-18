from copy import deepcopy

import pytest

from qa.azurelinux_scan_coverage import verify_coverage

SCAN = {"distro": {"name": "azurelinux", "version": "3.0"}, "descriptor": {
    "db": {"status": {"valid": True}, "providers": {"mariner": {"captured": "2026-12-18"}}}}}
SBOM = {"components": [{"name": "msodbcsql18", "purl": "pkg:rpm/azurelinux/msodbcsql18@18.7"},
                       {"name": "python3", "purl": "pkg:rpm/azurelinux/python3@3.12"}]}
INVENTORY = "msodbcsql18\npython3\ngpg-pubkey\n"


def test_full_coverage_not_authorization():
    result = verify_coverage(SCAN, SBOM, INVENTORY)
    assert result["installed_rpm_names"] == 2
    assert not result["production_authorized"]


@pytest.mark.parametrize("case", ["distro", "invalid_db", "missing_feed", "missing_names", "missing_rpm", "empty_sbom"])
def test_incomplete_coverage_rejected(case):
    scan, sbom, inventory = deepcopy(SCAN), deepcopy(SBOM), INVENTORY
    if case == "distro":
        scan["distro"]["name"] = "unknown"
    elif case == "invalid_db":
        scan["descriptor"]["db"]["status"]["valid"] = False
    elif case == "missing_feed":
        scan["descriptor"]["db"]["providers"] = {}
    elif case == "missing_names":
        inventory = ""
    elif case == "missing_rpm":
        inventory += "missing-package\n"
    else:
        sbom["components"] = []
    with pytest.raises(ValueError):
        verify_coverage(scan, sbom, inventory)
