"""Synthetic CI receipts: stale, incomplete and failed evidence must fail closed."""
from copy import deepcopy

import pytest

from release.review_evidence import ARTIFACTS, JOBS, evaluate

SHA = "a" * 40


def receipt():
    run = dict(id=123, run_attempt=2, head_sha=SHA, name="Foundation CI",
               event="pull_request", status="completed", conclusion="success")
    jobs = dict(total_count=len(JOBS), jobs=[
        dict(name=name, run_id=123, run_attempt=2, head_sha=SHA,
             status="completed", conclusion="success") for name in sorted(JOBS)])
    artifacts = dict(total_count=len(ARTIFACTS), artifacts=[
        dict(name=name, id=i+1, size_in_bytes=100, expired=False,
             workflow_run=dict(id=123, head_sha=SHA))
        for i, name in enumerate(sorted(ARTIFACTS))])
    return run, jobs, artifacts


def test_consistent_receipt_never_authorizes_release():
    result = evaluate(SHA, *receipt())
    assert result["status"] == "engineering_receipt_consistent"
    assert not result["deployment_authorized"]
    assert not result["human_review_complete"]
    assert not result["artifact_bytes_verified"]


@pytest.mark.parametrize("target,key,value", [
    ("run", "head_sha", "b" * 40),
    ("run", "conclusion", "failure"),
    ("run", "event", "workflow_dispatch"),
    ("job", "run_attempt", 1),
    ("job", "run_id", 456),
    ("job", "conclusion", "skipped"),
    ("job", "head_sha", "b" * 40),
    ("artifact", "expired", True),
    ("artifact", "size_in_bytes", 0),
    ("artifact", "workflow_run", {"id": 456, "head_sha": SHA}),
])
def test_mismatched_receipt_rejected(target, key, value):
    run, jobs, artifacts = deepcopy(receipt())
    obj = {"run": run, "job": jobs["jobs"][0],
           "artifact": artifacts["artifacts"][0]}[target]
    obj[key] = value
    with pytest.raises(ValueError):
        evaluate(SHA, run, jobs, artifacts)


@pytest.mark.parametrize("collection", ["jobs", "artifacts"])
def test_missing_required_evidence_rejected(collection):
    run, jobs, artifacts = receipt()
    group = jobs if collection == "jobs" else artifacts
    group[collection].pop()
    with pytest.raises(ValueError, match="Incomplete"):
        evaluate(SHA, run, jobs, artifacts)
    group["total_count"] -= 1
    with pytest.raises(ValueError, match="Required"):
        evaluate(SHA, run, jobs, artifacts)


def test_paired_validation_artifact_required():
    run, jobs, artifacts = receipt()
    artifacts["artifacts"] = [a for a in artifacts["artifacts"]
                              if a["name"] != "paired-candidate-validation"]
    artifacts["total_count"] -= 1
    with pytest.raises(ValueError, match="Required artifact missing"):
        evaluate(SHA, run, jobs, artifacts)
