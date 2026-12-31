"""Verify both downloaded engineering bundles; never authorize deployment."""
import argparse
import hashlib
import json
import re
from pathlib import Path

from release.managed_infrastructure import check_template
from release.private_bundle import verify as verify_private
from release.verify import verify as verify_synthetic


def read(root, name):
    return json.loads((root / name).read_text())


def audit(root):
    python = read(root, "python-audit.json")
    dependencies = python.get("dependencies")
    if not isinstance(dependencies, list) or not dependencies:
        raise ValueError("Missing Python audit")
    for dep in dependencies:
        if dep.get("skip_reason") or dep.get("vulns") != []:
            raise ValueError("Python audit unresolved")
    counts = read(root, "node-audit.json").get("metadata", {}).get("vulnerabilities", {})
    for severity in ("high", "critical"):
        if type(counts.get(severity)) is not int or counts[severity] != 0:
            raise ValueError("Node audit unresolved")


def validate(synthetic, private, commit):
    synthetic, private = Path(synthetic), Path(private)
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Invalid expected commit")
    s, p = verify_synthetic(synthetic), verify_private(private)
    if s["commit"] != commit or p["commit"] != commit:
        raise ValueError("Candidate commit mismatch")
    if s.get("schema") != "0008" or not re.fullmatch(r"sha256:[0-9a-f]{64}", s.get("image_id", "")):
        raise ValueError("Invalid synthetic schema or image")
    if s["files"]["source.tar.gz"] != p["files"]["source.tar.gz"]:
        raise ValueError("Candidate source mismatch")
    for root in (synthetic, private):
        audit(root)
        check_template(read(root, "arm.json"))
    rollback = read(synthetic, "rollback.json")
    if (rollback.get("status") != "passed" or rollback.get("mode") != "synthetic_local_sqlite"
            or rollback.get("production_restore_validated") is not False
            or rollback.get("before", {}).get("schema") != "0006"
            or rollback.get("upgraded", {}).get("schema") != "0008"
            or rollback.get("restored") != rollback["before"]
            or rollback.get("reupgraded") != rollback["upgraded"]):
        raise ValueError("Rollback evidence mismatch")
    smoke = read(private, "smoke.json")
    for name in ("api_odbc", "api_disabled_startup", "functions_odbc",
                 "functions_binding_index", "poll_disabled", "custom_activation_blocked", "locks_verified"):
        if smoke.get(name) is not True:
            raise ValueError("Private image check missing")
    if smoke.get("live_host_validated") is not False or smoke.get("production_authorized") is not False:
        raise ValueError("Unexpected live claim")
    odbc = read(private, "odbc-connection-smoke.json")
    expected = {"mode": "isolated_disposable_sql_server",
                "api_image_id": p["images"]["api"], "functions_image_id": p["images"]["functions"],
                "api_connection_passed": True, "functions_connection_passed": True,
                "azure_validated": False, "production_authorized": False}
    if set(odbc) != set(expected) or any(
            type(odbc[key]) is not type(value) or odbc[key] != value for key, value in expected.items()):
        raise ValueError("ODBC connection evidence mismatch")
    return {"commit": commit, "status": "verified_engineering_bundles",
            "manifest_sha256": {name: hashlib.sha256((root / "manifest.json").read_bytes()).hexdigest()
                                for name, root in (("synthetic", synthetic), ("private", private))},
            "managed_template_policy_passed": True,
            "dependency_audit_policy_passed": True, "local_restore_evidence_present": True,
            "artifact_checksums_verified": True, "production_authorized": False,
            "human_review_complete": False, "live_host_validated": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("synthetic")
    parser.add_argument("private")
    parser.add_argument("commit")
    args = parser.parse_args()
    print(json.dumps(validate(args.synthetic, args.private, args.commit), indent=2))
