"""Fail-closed review of an exact local image's scanner report and CycloneDX SBOM."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROLES = {"synthetic-api", "private-api", "private-functions", "private-worker"}
SEVERITIES = {"critical", "high", "medium", "low", "negligible", "unknown"}


def evaluate(scan, sbom, commit, image, role):
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
        raise ValueError("Invalid release identity")
    if role not in ROLES:
        raise ValueError("Unexpected image role")
    if sbom.get("bomFormat") != "CycloneDX" or not isinstance(sbom.get("components"), list) or not sbom["components"]:
        raise ValueError("Missing or empty SBOM")
    if not isinstance(scan.get("matches"), list):
        raise ValueError("Missing scanner match inventory")
    if not isinstance(scan.get("descriptor"), dict) or not scan["descriptor"].get("version"):
        raise ValueError("Missing scanner version")
    if (scan.get("ignoredMatches") not in (None, [])
            or scan["descriptor"].get("db", {}).get("status", {}).get("valid") is not True):
        raise ValueError("Invalid or suppressed image scan")
    if not isinstance(scan.get("source"), dict) or scan["source"].get("type") != "image":
        raise ValueError("Missing image scan source")
    target = scan["source"].get("target")
    if not isinstance(target, dict) or target.get("imageID") != image:
        raise ValueError("Scanner image identity mismatch")
    counts = {severity: 0 for severity in sorted(SEVERITIES)}
    for match in scan["matches"]:
        severity = match["vulnerability"]["severity"].lower()
        if severity not in SEVERITIES:
            raise ValueError("Unknown severity vocabulary")
        counts[severity] += 1
    return {
        "commit": commit, "image_id": image, "role": role,
        "components": len(sbom["components"]), "scanner_version": scan["descriptor"]["version"],
        "severity_matches": counts, "policy_passed": not any(counts[key] for key in ("high", "critical", "unknown")),
        "unknown_severity_review_required": counts["unknown"] > 0,
        "human_security_review_required": True, "production_authorized": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scan", type=Path)
    parser.add_argument("sbom", type=Path)
    parser.add_argument("commit")
    parser.add_argument("image")
    parser.add_argument("role")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = evaluate(json.loads(args.scan.read_text()), json.loads(args.sbom.read_text()),
                      args.commit, args.image, args.role)
    report["sha256"] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (args.scan, args.sbom)}
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))
    if not report["policy_passed"]:
        raise SystemExit("Security hold: unresolved high, critical or unknown scanner matches")


if __name__ == "__main__":
    main()
