"""Verify previously scanned exact synthetic bundle identities before isolated rehearsal."""
import json
import sys
from pathlib import Path
from hashlib import sha256

from qa.azurelinux_scan_coverage import verify_coverage
from release.image_security import evaluate
from release.verify import verify

CANDIDATES = {
    "prior": ("60caf6f609e65fb90f70e3a8f3fcd9a0be9ce0c0", "sha256:9b12ca54d3eaaefb683fbdb80bfac0bfef0f66f85e07c394f42ece05a67aa181", 50226871279),
    "candidate": ("026d17334a94b8ea99d06a0f8cf1fdff6d3b2916", "sha256:eaf7b69d8f09026b036aeef24318e2be74c2bc37ed8af72436d86e805ab7a004", 50231289217),
}


def check(root, label):
    commit, image, run = CANDIDATES[label]
    bundle, security = root / label / "bundle", root / label / "security"
    manifest = verify(bundle)
    assert (manifest["commit"], manifest["image_id"], manifest["schema"]) == (commit, image, "0008")
    scan_file, sbom_file = security / "findings.json", security / "sbom.cdx.json"
    scan, sbom = json.loads(scan_file.read_text()), json.loads(sbom_file.read_text())
    expected = evaluate(scan, sbom, commit, image, "synthetic-api")
    expected["sha256"] = {p.name: sha256(p.read_bytes()).hexdigest() for p in (scan_file, sbom_file)}
    assert expected == json.loads((security / "gate.json").read_text())
    assert expected["policy_passed"] and not expected["unknown_severity_review_required"]
    coverage = verify_coverage(scan, sbom, (bundle / "api-os-names.txt").read_text())
    assert coverage == json.loads((security / "azurelinux-coverage.json").read_text())
    return {"run_id": run, "commit": commit, "image_id": image, "gate": expected,
            "coverage": coverage, "production_authorized": False}


if __name__ == "__main__":
    root = Path(sys.argv[1])
    print(json.dumps({label: check(root, label) for label in CANDIDATES}, indent=2))
