"""Verify an isolated API image as a test fixture, never as managed-host evidence."""
import hashlib
import json
import re
import tarfile
from pathlib import Path

from qa.azurelinux_scan_coverage import verify_coverage
from release.image_security import evaluate
from release.private_bundle import verify

INPUTS = ("requirements.txt", "requirements-sql.txt")


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_inputs(archive, source):
    """A previous fixture lock may be reused only when direct inputs are identical."""
    with tarfile.open(archive, "r:gz") as tar:
        for name in INPUTS:
            matches = [member for member in tar.getmembers() if member.name == name]
            if len(matches) != 1 or not matches[0].isfile() or matches[0].size > 100_000:
                raise ValueError("Missing or ambiguous fixture dependency inputs")
            with tar.extractfile(matches[0]) as handle:
                if handle.read() != (source / name).read_bytes():
                    raise ValueError("Fixture dependency inputs differ from candidate")


def verify_fixture(bundle, security, source, fixture_commit, candidate_commit):
    if not all(re.fullmatch(r"[a-f0-9]{40}", v) for v in (fixture_commit, candidate_commit)):
        raise ValueError("Invalid fixture or candidate commit")
    manifest = verify(bundle)
    if manifest["commit"] != fixture_commit:
        raise ValueError("Fixture manifest commit mismatch")
    image = manifest["images"]["api"]
    check_inputs(bundle / "source.tar.gz", source)
    raw, sbom = (json.loads((security / n).read_text()) for n in ("findings.json", "sbom.cdx.json"))
    if raw.get("ignoredMatches") or raw.get("descriptor", {}).get("db", {}).get("status", {}).get("valid") is not True:
        raise ValueError("Invalid or suppressed fixture scan")
    gate = evaluate(raw, sbom, fixture_commit, image, "private-api")
    gate["sha256"] = {n: checksum(security / n) for n in ("findings.json", "sbom.cdx.json")}
    if (gate != json.loads((security / "gate.json").read_text())
            or not gate["policy_passed"] or gate["unknown_severity_review_required"]):
        raise ValueError("Fixture security hold or receipt mismatch")
    coverage = verify_coverage(raw, sbom, (bundle / "api-os-names.txt").read_text())
    if coverage != json.loads((security / "azurelinux-coverage.json").read_text()):
        raise ValueError("Fixture coverage receipt mismatch")
    return {
        "mode": "local_fixture_only", "candidate_commit": candidate_commit,
        "fixture_commit": fixture_commit, "fixture_image_id": image,
        "dependency_inputs_match": True,
        "lock_sha256": checksum(bundle / "requirements-sql.lock"),
        "fixture_policy_passed": True, "coverage_verified": True,
        "managed_host_security_verified": False, "custom_functions_image_cleared": False,
        "deployment_authorized": False, "production_authorized": False,
        "fixture_gate": gate,
    }


def validate_receipt(receipt, candidate_commit, lock_digest):
    """Require the fixture to be distinct from the managed host or release gate."""
    if (receipt.get("mode") != "local_fixture_only" or receipt.get("candidate_commit") != candidate_commit
            or receipt.get("lock_sha256") != lock_digest
            or not re.fullmatch(r"[a-f0-9]{40}", receipt.get("fixture_commit", ""))
            or not re.fullmatch(r"sha256:[a-f0-9]{64}", receipt.get("fixture_image_id", ""))
            or any(receipt.get(key) is not True for key in
                   ("dependency_inputs_match", "fixture_policy_passed", "coverage_verified"))
            or any(receipt.get(key) is not False for key in
                   ("managed_host_security_verified", "custom_functions_image_cleared",
                    "deployment_authorized", "production_authorized"))):
        raise ValueError("Fixture receipt not bound to disabled candidate")
    gate = receipt.get("fixture_gate", {})
    if (gate.get("role") != "private-api" or gate.get("commit") != receipt["fixture_commit"]
            or gate.get("image_id") != receipt["fixture_image_id"]
            or gate.get("policy_passed") is not True
            or gate.get("unknown_severity_review_required") is not False
            or gate.get("production_authorized") is not False):
        raise ValueError("Invalid fixture scan receipt")
