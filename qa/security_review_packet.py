"""Offline, checksum-bound review worklist; never changes the release gate."""
import argparse
import hashlib
import json
import zipfile
from pathlib import Path

from release.image_security import evaluate

ROLES = ("synthetic-api", "private-api", "private-functions")
FILES = {"findings.json", "sbom.cdx.json", "gate.json"}
MAX_MEMBER_BYTES = 128 * 1024 * 1024


def component_origin(role, package_type, paths):
    """Route findings for review only. Never grant an exception based on a path."""
    if package_type == "deb":
        return "distribution"
    if role == "private-functions" and paths and not any(".." in p.split("/") for p in paths):
        for prefix, group in (("/azure-functions-host/", "vendor_host"),
                              ("/FuncExtensionBundles/", "vendor_extension"),
                              ("/opt/python/", "vendor_python"),
                              ("/home/site/wwwroot/", "application")):
            if all(p.startswith(prefix) for p in paths):
                return group
    return "manual_review"


def inspect_archive(path, commit, image, role):
    """Expected commit/image must come from separately verified CI evidence."""
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        names = [entry.filename for entry in entries]
        if len(names) != len(set(names)) or not FILES <= set(names):
            raise ValueError("Incomplete or ambiguous scanner artifact")
        if any(entry.file_size > MAX_MEMBER_BYTES for entry in entries):
            raise ValueError("Scanner member too large")
        files = {name: archive.read(name) for name in FILES}
    scan, sbom, gate = (json.loads(files[name]) for name in ("findings.json", "sbom.cdx.json", "gate.json"))
    expected = evaluate(scan, sbom, commit, image, role)
    expected["sha256"] = {name: hashlib.sha256(files[name]).hexdigest()
                          for name in ("findings.json", "sbom.cdx.json")}
    if gate != expected:
        raise ValueError("Exact-image gate or scanner hashes mismatch")
    groups = {}
    for match in scan["matches"]:
        v, a = match["vulnerability"], match["artifact"]
        severity = v["severity"].lower()
        if severity not in {"critical", "high", "unknown"}:
            continue
        fix = v.get("fix") or {}
        versions = tuple(sorted(set(fix.get("versions") or [])))
        key = (severity, v["id"], v["namespace"], a["name"], a["version"], a["type"],
               fix.get("state", "unknown"), versions)
        if key not in groups:
            # Human must confirm applicability, vendor release and remediation.
            action = ("review_supported_vendor_host_update" if role == "private-functions" and a["type"] in {"dotnet","binary"}
                      else "review_distribution_advisory" if a["type"] == "deb"
                      else "review_supported_dependency_update")
            groups[key] = {"severity": severity, "id": v["id"], "namespace": v["namespace"],
                           "package": a["name"], "installed_version": a["version"], "type": a["type"],
                           "fix_state": fix.get("state", "unknown"), "fixed_versions": list(versions),
                           "suggested_review": action, "review_status": "unresolved", "match_count": 0,
                           "paths": set(), "advisories": set()}
        row = groups[key]
        row["match_count"] += 1
        row["paths"].update(str(item["path"]) for item in a.get("locations", []) if item.get("path"))
        row["advisories"].update(str(url) for url in (v.get("urls") or []))
    findings = sorted(groups.values(), key=lambda x: (x["severity"], x["package"], x["id"], x["namespace"]))
    for row in findings:
        row["paths"] = sorted(row["paths"])
        row["origin_hint"] = component_origin(role, row["type"], row["paths"])
        if row["origin_hint"].startswith("vendor_"):
            row["suggested_review"] = "review_supported_vendor_host_update"
        elif role == "private-functions" and row["origin_hint"] == "manual_review":
            row["suggested_review"] = "establish_component_origin"
        row["advisories"] = sorted(row["advisories"])
    total = sum(row["match_count"] for row in findings)
    high_critical = expected["severity_matches"]["high"] + expected["severity_matches"]["critical"]
    if total != high_critical + expected["severity_matches"]["unknown"]:
        raise ValueError("Finding reconciliation failed")
    with Path(path).open("rb") as handle:
        archive_hash = hashlib.file_digest(handle, "sha256").hexdigest()
    return {"commit": commit, "role": role, "image_id": image, "archive_sha256": archive_hash,
            "scanner_version": expected["scanner_version"], "component_count": expected["components"],
            "blocking_matches": total, "high_critical_matches": high_critical, "unique_review_rows": len(findings),
            "fixed_version_matches": sum(row["match_count"] for row in findings if row["fixed_versions"]),
            "severity_matches": expected["severity_matches"], "policy_passed": expected["policy_passed"],
            "unknown_severity_review_required": expected["unknown_severity_review_required"],
            "findings": findings, "human_security_review_required": True,
            "production_authorized": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifact_dir", type=Path)
    parser.add_argument("commit")
    parser.add_argument("output", type=Path)
    parser.add_argument("--synthetic-image", required=True)
    parser.add_argument("--api-image", required=True)
    parser.add_argument("--functions-image", required=True)
    a = parser.parse_args()
    roles = zip(ROLES, (a.synthetic_image, a.api_image, a.functions_image))
    reports = [inspect_archive(a.artifact_dir / f"candidate-security-{role}.zip",
                               a.commit, image, role) for role, image in roles]
    packet = {"mode": "offline_security_review_only", "commit": a.commit, "images": reports,
              "origin_authenticated_by_this_tool": False, "production_authorized": False}
    with a.output.open("x") as out:
        json.dump(packet, out, indent=2)
    print(json.dumps([{k: report[k] for k in ("role", "blocking_matches", "high_critical_matches", "unique_review_rows",
                                             "fixed_version_matches", "policy_passed")}
                      for report in reports], indent=2))


if __name__ == "__main__":
    main()
