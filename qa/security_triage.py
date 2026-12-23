"""Summarize scanner matches, preserving unresolved findings and fix availability."""
import argparse
import json
from collections import Counter
from pathlib import Path


def triage(report):
    matches = report["matches"]
    rows = []
    for match in matches:
        vulnerability = match["vulnerability"]
        if vulnerability["severity"].lower() not in {"high", "critical", "unknown"}:
            continue
        artifact = match["artifact"]
        fix = vulnerability.get("fix") or {}
        rows.append({
            "id": vulnerability["id"],
            "severity": vulnerability["severity"],
            "package": artifact["name"],
            "installed_version": artifact["version"],
            "type": artifact["type"],
            "fix_state": fix.get("state", "unknown"),
            "fixed_versions": fix.get("versions") or [],
        })
    rows.sort(key=lambda row: (row["severity"] != "Critical", row["package"], row["id"]))
    return {
        "high_critical_matches": sum(row["severity"].lower() != "unknown" for row in rows),
        "blocking_matches": len(rows),
        "fix_version_available_matches": sum(bool(row["fixed_versions"]) for row in rows),
        "by_severity": dict(Counter(row["severity"] for row in rows)),
        "by_package": dict(Counter(row["package"] for row in rows)),
        "findings": rows,
        "security_review_required": True,
        "production_authorized": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = triage(json.loads(args.report.read_text()))
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({key: value for key, value in result.items() if key != "findings"}, indent=2))
