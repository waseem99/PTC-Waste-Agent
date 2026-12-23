"""Independent, same-run managed engineering evidence gate; never deploys."""
import argparse
import json
import re
import zipfile
from pathlib import Path

from qa.azurelinux_scan_coverage import verify_coverage
from release import final_gate, image_security, managed_functions, managed_fixture, validate_candidate

REQUIRED_JOBS = {
    "python", "frontend", "container", "secret-scan", "browser", "infrastructure",
    "sql-compat", "dependency-audit", "performance", "release-candidate",
    "private-image", "managed-code-review",
}


def read(root, name):
    return json.loads((root / name).read_text())


def validate_jobs(jobs):
    if set(jobs) != REQUIRED_JOBS | {"image-security"}:
        raise ValueError("Incomplete or unexpected CI job inventory")
    if any(jobs[name].get("result") != "success" for name in REQUIRED_JOBS):
        raise ValueError("Required engineering job did not pass")
    if jobs["image-security"].get("result") not in {"success", "failure"}:
        raise ValueError("Image scan jobs did not finish")


def verify_image(root, image, role, commit, rpm_names=None):
    raw, sbom = (read(root, n) for n in ("findings.json", "sbom.cdx.json"))
    if raw.get("ignoredMatches") or raw.get("descriptor", {}).get("db", {}).get("status", {}).get("valid") is not True:
        raise ValueError("Invalid or suppressed image scan")
    gate = image_security.evaluate(raw, sbom, commit, image, role)
    gate["sha256"] = {n: managed_fixture.checksum(root / n) for n in ("findings.json", "sbom.cdx.json")}
    if gate != read(root, "gate.json"):
        raise ValueError("Image scan receipt mismatch")
    if role != "private-functions":
        if not gate["policy_passed"] or gate["unknown_severity_review_required"]:
            raise ValueError("API image security hold")
        if rpm_names is None or verify_coverage(raw, sbom, rpm_names) != read(root, "azurelinux-coverage.json"):
            raise ValueError("API coverage receipt mismatch")
    return gate


def verify_custom_inventory(scan, sbom, inventory):
    """Check the disabled host's actual installed package names and versions."""
    distro = scan.get("distro", {})
    providers = scan.get("descriptor", {}).get("db", {}).get("providers", {})
    if distro.get("name") != "debian" or not providers.get("debian", {}).get("captured"):
        raise ValueError("Missing Debian scan coverage")
    installed = set()
    for line in inventory.splitlines():
        fields = line.split("\t")
        if len(fields) != 2 or not all(fields):
            raise ValueError("Malformed Debian inventory")
        installed.add(tuple(fields))
    observed = {(c["name"], c["version"]) for c in sbom["components"]
                if c.get("purl", "").startswith("pkg:deb/")}
    if not installed or installed - observed:
        raise ValueError(f"Incomplete Debian SBOM coverage ({len(installed - observed)} missing)")
    return {"installed_deb_packages": len(installed), "debian_feed_present": True,
            "missing_packages": 0, "production_authorized": False}


def check(synthetic, private, performance, synthetic_scan, private_scan, custom_scan,
          managed, source, jobs, commit, run_id):
    validate_jobs(jobs)
    if not re.fullmatch(r"[1-9][0-9]*", run_id):
        raise ValueError("Invalid CI run ID")
    candidate = validate_candidate.validate(synthetic, private, commit)
    performance_gate = final_gate.check(candidate, read(performance, "load.json"), commit)
    s, p = read(synthetic, "manifest.json"), read(private, "manifest.json")
    api = verify_image(synthetic_scan, s["image_id"], "synthetic-api", commit,
                       (synthetic / "api-os-names.txt").read_text())
    fixture = managed_fixture.verify_fixture(private, private_scan, source, commit, commit)
    custom = verify_image(custom_scan, p["images"]["functions"], "private-functions", commit)
    coverage = verify_custom_inventory(read(custom_scan, "findings.json"), read(custom_scan, "sbom.cdx.json"),
                                       (private / "functions-os.txt").read_text())
    # A failed scan matrix must be explained by the excluded custom-image policy alone.
    expected = "success" if custom["policy_passed"] else "failure"
    if jobs["image-security"]["result"] != expected:
        raise ValueError("Image security matrix result inconsistent with reviewed receipts")
    if read(custom_scan, "host.json") != {
        "mode": "local_azurite_disabled_host", "first_boot": True, "restart": True,
        "authorized_health_disabled": True, "anonymous_denied": True,
        "production_authorized": False, "live_azure_validated": False,
    }:
        raise ValueError("Missing isolated custom host evidence")
    package = managed / "managed-functions-review.zip"
    result = managed_functions.verify(package, None, commit)
    if result != read(managed, "package.json"):
        raise ValueError("Package inventory receipt mismatch")
    with zipfile.ZipFile(package) as archive:
        lock_digest = managed_functions.digest(archive.read("requirements.txt"))
    if fixture != read(managed, "verified-fixture-image.json") or lock_digest != fixture["lock_sha256"]:
        raise ValueError("Package not bound to same-run API fixture and lock")
    result = managed_functions.review_evidence(result, managed, lock_digest)
    if not result["package_policy_passed"] or result != read(managed, "gate.json"):
        raise ValueError("Managed package security hold or receipt mismatch")
    return {
        "status": "managed_engineering_review_passed",
        "commit": commit, "workflow_run_id": run_id,
        "required_jobs_passed": sorted(REQUIRED_JOBS),
        "candidate": candidate, "performance": performance_gate,
        "synthetic_api_security": api, "private_api_security": fixture["fixture_gate"],
        "managed_package": result, "custom_functions_security": custom,
        "custom_functions_inventory": coverage, "custom_functions_selected": False, "custom_functions_image_cleared": False,
        "managed_host_security_verified": False, "live_host_validated": False,
        "private_integration_validated": False, "human_review_complete": False,
        "deployment_authorized": False, "production_authorized": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("synthetic", "private", "performance", "synthetic_scan", "private_scan",
                 "custom_scan", "managed", "source", "jobs"):
        parser.add_argument(name, type=Path)
    parser.add_argument("commit")
    parser.add_argument("run_id")
    args = parser.parse_args()
    print(json.dumps(check(args.synthetic, args.private, args.performance, args.synthetic_scan,
                           args.private_scan, args.custom_scan, args.managed, args.source,
                           json.loads(args.jobs.read_text()), args.commit, args.run_id), indent=2))


if __name__ == "__main__":
    main()
