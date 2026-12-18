"""Offline CI receipt validation for engineering review only; not authentication."""
import argparse
import json
import re
from pathlib import Path

JOBS = frozenset({
    "python", "frontend", "container", "secret-scan", "browser",
    "infrastructure", "sql-compat", "dependency-audit", "performance",
    "release-candidate", "private-image", "release-gate",
    "image-security (synthetic-release-candidate, application-image.tar.gz, synthetic-api)",
    "image-security (private-dev-deployment-review, api-image.tar.gz, private-api)",
    "image-security (private-dev-deployment-review, functions-image.tar.gz, private-functions)",
})
ARTIFACTS = frozenset({
    "synthetic-release-candidate", "private-dev-deployment-review",
    "dependency-audit-evidence", "synthetic-browser-evidence",
    "synthetic-performance-evidence", "microsoft-integration-build",
    "paired-candidate-validation",
    "candidate-security-synthetic-api", "candidate-security-private-api",
    "candidate-security-private-functions",
})


def evaluate(commit, run, jobs, artifacts):
    """Check a trusted-export receipt's consistency. Never authorize deployment."""
    if not isinstance(commit, str) or not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Invalid candidate commit")
    run_id = run.get("id")
    attempt = run.get("run_attempt")
    if (type(run_id) is not int or run_id <= 0 or type(attempt) is not int
            or attempt <= 0 or run.get("head_sha") != commit
            or run.get("name") != "Foundation CI"
            or run.get("event") not in {"pull_request", "push"}
            or run.get("status") != "completed" or run.get("conclusion") != "success"):
        raise ValueError("Candidate workflow not verified")
    if jobs.get("total_count") != len(jobs.get("jobs", [])):
        raise ValueError("Incomplete job export")
    observed = {}
    for item in jobs["jobs"]:
        name = item.get("name")
        if (not isinstance(name, str) or name in observed
                or item.get("run_id") != run_id or item.get("run_attempt") != attempt
                or item.get("head_sha") != commit or item.get("status") != "completed"
                or item.get("conclusion") != "success"):
            raise ValueError("Job mismatch or unsuccessful job")
        observed[name] = item
    if not JOBS.issubset(observed):
        raise ValueError("Required job missing")
    if artifacts.get("total_count") != len(artifacts.get("artifacts", [])):
        raise ValueError("Incomplete artifact export")
    selected = {}
    for item in artifacts["artifacts"]:
        name = item.get("name")
        if name not in ARTIFACTS:
            continue
        workflow = item.get("workflow_run") or {}
        if (name in selected or item.get("expired") is not False
                or workflow.get("id") != run_id or workflow.get("head_sha") != commit
                or type(item.get("id")) is not int or item["id"] <= 0
                or type(item.get("size_in_bytes")) is not int or item["size_in_bytes"] <= 0):
            raise ValueError("Artifact mismatch or unavailable")
        selected[name] = item["id"]
    if set(selected) != ARTIFACTS:
        raise ValueError("Required artifact missing")
    return {"commit": commit, "run_id": run_id, "attempt": attempt,
            "status": "engineering_receipt_consistent", "jobs": sorted(observed),
            "artifact_ids": selected, "artifact_bytes_verified": False,
            "human_review_complete": False, "deployment_authorized": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("commit")
    parser.add_argument("run", type=Path)
    parser.add_argument("jobs", type=Path)
    parser.add_argument("artifacts", type=Path)
    args = parser.parse_args()
    result = evaluate(args.commit, *[json.loads(p.read_text()) for p in
                                   (args.run, args.jobs, args.artifacts)])
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
