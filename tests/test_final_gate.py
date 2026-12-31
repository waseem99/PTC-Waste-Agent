"""Final gate negative tests; all receipts here are invented."""
from copy import deepcopy

import pytest

from release.final_gate import ROUTES, check

SHA = "a" * 40


def evidence():
    candidate = dict(commit=SHA, status="verified_engineering_bundles",
                     managed_template_policy_passed=True, dependency_audit_policy_passed=True, local_restore_evidence_present=True,
                     artifact_checksums_verified=True, production_authorized=False,
                     human_review_complete=False, live_host_validated=False,
                     manifest_sha256={"synthetic": "b" * 64, "private": "c" * 64})
    row = dict(requests=30, errors=0, mean_ms=300, p95_ms=1000, max_ms=1200)
    load = dict(mode="synthetic_local_http", users=15, requests_per_user=10,
                production_sla_validated=False, provisional_gate={"max_errors": 0, "p95_ms": 10000},
                overall=dict(row, requests=150), routes={name: dict(row) for name in ROUTES})
    return candidate, load


def test_final_gate_never_authorizes_production():
    out = check(*evidence(), SHA)
    assert out["status"] == "synthetic_engineering_gate_passed"
    assert out["p95_limit_ms"] == 10000
    assert not out["production_authorized"]
    assert not out["private_integration_validated"]


@pytest.mark.parametrize("key,value", [
    ("commit", "d" * 40), ("artifact_checksums_verified", False),
    ("production_authorized", True), ("manifest_sha256", {}),
    ("managed_template_policy_passed", False), ("dependency_audit_policy_passed", False), ("local_restore_evidence_present", False),
])
def test_candidate_evidence_mismatch(key, value):
    candidate, load = evidence()
    candidate[key] = value
    with pytest.raises(ValueError):
        check(candidate, load, SHA)


@pytest.mark.parametrize("key,value", [
    ("requests", 149), ("errors", 1), ("p95_ms", float("nan")), ("p95_ms", -1),
])
def test_bad_performance_data(key, value):
    candidate, load = evidence()
    load["overall"][key] = value
    with pytest.raises(ValueError):
        check(candidate, load, SHA)


def test_threshold_and_route_integrity():
    candidate, load = evidence()
    bad = deepcopy(load)
    bad["overall"].update(p95_ms=10001, max_ms=11000)
    with pytest.raises(ValueError, match="Performance gate"):
        check(candidate, bad, SHA)
    bad = deepcopy(load)
    bad["routes"].pop("forecast")
    with pytest.raises(ValueError, match="Incomplete route"):
        check(candidate, bad, SHA)
    bad = deepcopy(load)
    bad["provisional_gate"]["p95_ms"] = 20000
    with pytest.raises(ValueError, match="Unexpected load"):
        check(candidate, bad, SHA)
    bad = deepcopy(load)
    bad["routes"]["quality"]["errors"] = 1
    with pytest.raises(ValueError, match="error count"):
        check(candidate, bad, SHA)
