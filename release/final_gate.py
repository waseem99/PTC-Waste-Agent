"""Final engineering evidence check. Does not authorize integration or deployment."""
import argparse
import json
import math
import re
from pathlib import Path

ROUTES = frozenset({"kpis", "quality", "cases", "forecast", "status"})
LIMIT = 10000


def metric(row, requests):
    if (type(row.get("requests")) is not int or row["requests"] != requests
            or type(row.get("errors")) is not int or row["errors"] != 0):
        raise ValueError("Unexpected request or error count")
    for name in ("mean_ms", "p95_ms", "max_ms"):
        value = row.get(name)
        if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
            raise ValueError("Invalid latency evidence")
    if row["p95_ms"] > row["max_ms"] or row["mean_ms"] > row["max_ms"]:
        raise ValueError("Inconsistent latency evidence")


def check(candidate, load, commit):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Invalid expected commit")
    if candidate.get("commit") != commit or candidate.get("status") != "verified_engineering_bundles":
        raise ValueError("Candidate evidence mismatch")
    for key in ("managed_template_policy_passed", "dependency_audit_policy_passed", "local_restore_evidence_present",
                "artifact_checksums_verified"):
        if candidate.get(key) is not True:
            raise ValueError("Missing candidate evidence")
    for key in ("production_authorized", "human_review_complete", "live_host_validated"):
        if candidate.get(key) is not False:
            raise ValueError("Unexpected authorization or live claim")
    digests = candidate.get("manifest_sha256", {})
    if set(digests) != {"synthetic", "private"} or not all(
            isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value)
            for value in digests.values()):
        raise ValueError("Invalid manifest digests")
    if (load.get("mode") != "synthetic_local_http" or load.get("users") != 15
            or load.get("requests_per_user") != 10 or load.get("production_sla_validated") is not False
            or load.get("provisional_gate") != {"max_errors": 0, "p95_ms": LIMIT}):
        raise ValueError("Unexpected load profile or gate")
    overall = load["overall"]
    metric(overall, 150)
    if overall["p95_ms"] > LIMIT:
        raise ValueError("Performance gate failed")
    routes = load["routes"]
    if set(routes) != ROUTES:
        raise ValueError("Incomplete route evidence")
    for row in routes.values():
        metric(row, 30)
    return {"commit": commit, "status": "synthetic_engineering_gate_passed",
            "manifest_sha256": digests, "requests": 150, "errors": 0,
            "p95_ms": overall["p95_ms"], "p95_limit_ms": LIMIT,
            "forecast_p95_ms": routes["forecast"]["p95_ms"],
            "production_sla_validated": False, "human_review_complete": False,
            "private_integration_validated": False, "production_authorized": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("performance", type=Path)
    parser.add_argument("commit")
    args = parser.parse_args()
    print(json.dumps(check(json.loads(args.candidate.read_text()),
                           json.loads(args.performance.read_text()), args.commit), indent=2))
