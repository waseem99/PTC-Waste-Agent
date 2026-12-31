"""No cloud credentials, tenant endpoints or external business records."""
from datetime import datetime, timezone, timedelta
import json
import os
import subprocess
import sys

import pytest
from sqlalchemy import text

from worker.runner import execute, select_feed
from worker.synthetic import fixtures, sandbox

NOW = datetime(2026, 1, 1, 10, 15, tzinfo=timezone.utc)


def cli(*args, **env):
    return subprocess.run([sys.executable, "-m", "worker", *args], text=True, capture_output=True,
                          env={"PATH": os.environ["PATH"], **env})


@pytest.mark.parametrize("feed", ["quality", "waste"])
def test_cli(feed):
    for mode in ("validate", "synthetic"):
        res = cli("--feed", feed, "--mode", mode, APP_MODE="synthetic")
        assert res.returncode == 0, res.stdout + res.stderr
        report = json.loads(res.stdout)
        assert report["feed"] == feed and report["machines"] == 4
        assert report["production_authorized"] is False
        assert report["status"] == "success"
        assert report["accepted"] == (1 if mode == "synthetic" else 0)


def test_closed_cli(tmp_path):
    for args, env in [
        ([], {}), (["--mode", "synthetic", "--feed", "states"], {"APP_MODE": "synthetic"}),
        (["--mode", "synthetic", "--feed", "quality"], {"APP_MODE": "private-dev"}),
        (["--mode", "validate", "--feed", "quality"], {"APP_MODE": "synthetic", "DATABASE_URL": "secret"}),
        (["--mode", "private-dev", "--feed", "quality"], {"APP_MODE": "private-dev"}),
        (["--feed", "secret"], {}), (["--feed", "quality", "--mode", "synthetic"], {}),
    ]:
        res = cli(*args, **env)
        assert res.returncode != 0 and "secret" not in res.stdout + res.stderr
        assert not res.stderr and json.loads(res.stdout)["status"] == "failed"


def test_schedules(monkeypatch):
    monkeypatch.setenv("APP_MODE", "synthetic")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with sandbox() as engine:
        readers = fixtures(NOW)
        clock = NOW
        monkeypatch.setattr("backend.microsoft.pipeline.timestamp", lambda: clock.replace(tzinfo=None))
        for feed in ("quality", "waste"):
            report = execute(engine, readers, feed, clock)
            assert report["accepted"] == 1 and report["machines"] == 4
            assert execute(engine, readers, feed, clock)["status"] == "not_due"
        clock += timedelta(minutes=15)
        assert execute(engine, readers, "waste", clock)["status"] == "not_due"
        assert execute(engine, readers, "quality", clock)["accepted"] == 0
        with engine.connect() as conn:
            for table in ("quality_observations", "waste_reports"):
                assert conn.scalar(text("SELECT COUNT(*) FROM " + table)) == 4
            assert conn.scalar(text("SELECT COUNT(*) FROM connector_state")) == 2
            assert conn.scalar(text("SELECT COUNT(*) FROM connector_runs")) == 3


def test_exclusive_sources():
    sources = fixtures(NOW)
    with pytest.raises(ValueError):
        select_feed(sources + sources, "waste")
    with pytest.raises(ValueError):
        select_feed(sources, "states")
    source = sources[0].source
    source.items["mixed"] = dict(next(iter(source.items.values())), kind="states")
    with pytest.raises(ValueError):
        select_feed(sources, "quality")


@pytest.fixture
def session(monkeypatch):
    monkeypatch.setenv("APP_MODE", "synthetic")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with sandbox() as engine:
        yield engine


def test_partial_batch_restart_and_redaction(session, monkeypatch):
    from backend.microsoft.graph import GraphError
    from backend.microsoft.pipeline import configuration
    sources = fixtures(NOW)
    reader = sources[0]
    reader.source.items["second"] = dict(reader.source.items["quality"])
    original = reader.download

    def interrupted(row):
        if row["id"] == "second":
            raise GraphError("sensitive://invalid.example/?token=do-not-log")
        return original(row)

    monkeypatch.setattr(reader, "download", interrupted)
    first = execute(session, sources, "quality", NOW)
    assert first["status"] == "failed" and first["accepted"] == 1
    with session.connect() as conn:
        assert conn.scalar(text("SELECT checkpoint FROM connector_state")) is None
        assert conn.scalar(text("SELECT reason FROM connector_runs")) == "connector_failed"

    def recovered(row):
        if row["id"] == "second":
            return "new-revision", reader.payload.replace(b'"id": "q', b'"id": "additional')
        return original(row)

    monkeypatch.setattr(reader, "download", recovered)
    second = execute(session, sources, "quality", NOW)
    assert second["status"] == "success" and second["duplicates"] == second["accepted"] == 1
    with session.connect() as conn:
        assert conn.scalar(text("SELECT COUNT(*) FROM quality_observations")) == 8
        assert conn.scalar(text("SELECT checkpoint FROM connector_state WHERE id=:k"), {"k": configuration(reader)})


def test_expired_owner_cannot_publish(session, monkeypatch):
    from backend.microsoft import pipeline
    from backend.microsoft.graph import GraphError
    sources = fixtures(NOW)
    key = pipeline.configuration(sources[1])
    clock = NOW
    monkeypatch.setattr(pipeline, "timestamp", lambda: clock.replace(tzinfo=None))
    old, _ = pipeline.start(session, key)
    assert execute(session, sources, "waste", clock)["status"] == "busy"
    clock += timedelta(minutes=16)
    assert execute(session, sources, "waste", clock)["status"] == "success"
    with pytest.raises(GraphError, match="lease_lost"):
        pipeline.finish(session, key, old, "success", None, "bad")
    with session.connect() as conn:
        assert conn.scalar(text("SELECT status FROM connector_runs WHERE id=:id"), {"id": old}) == "interrupted"
        assert conn.scalar(text("SELECT checkpoint FROM connector_state")) != "bad"


def test_window_crossing_and_stale_delta(session, monkeypatch):
    from backend.microsoft import pipeline
    sources = fixtures(NOW)
    clock = NOW + timedelta(minutes=14)
    monkeypatch.setattr(pipeline, "timestamp", lambda: clock.replace(tzinfo=None))
    reader = sources[0]
    original = reader.download

    def slow(row):
        nonlocal clock
        clock += timedelta(minutes=2)
        return original(row)

    monkeypatch.setattr(reader, "download", slow)
    assert execute(session, sources, "quality", clock)["accepted"] == 1
    next_run = execute(session, sources, "quality", clock)
    assert next_run["status"] == "success" and not next_run["fresh"]
    assert execute(session, sources, "quality", clock)["status"] == "not_due"


def test_rejected_file_preserves_head_and_checkpoint(session, monkeypatch):
    from backend.microsoft import pipeline
    sources = fixtures(NOW)
    clock = NOW
    monkeypatch.setattr(pipeline, "timestamp", lambda: clock.replace(tzinfo=None))
    assert execute(session, sources, "waste", clock)["status"] == "success"
    with session.connect() as conn:
        checkpoint = conn.scalar(text("SELECT checkpoint FROM connector_state"))
    clock += timedelta(hours=1)
    sources[1].payload = b"invalid-workbook"
    result = execute(session, sources, "waste", clock)
    assert result["status"] == "failed" and result["rejected"] == 1
    with session.connect() as conn:
        assert conn.scalar(text("SELECT checkpoint FROM connector_state")) == checkpoint
        assert conn.scalar(text("SELECT COUNT(*) FROM waste_reports")) == 4


def test_private_scope_checked_before_identity_and_sql(monkeypatch):
    from worker import private
    called = []
    for k, v in {"WORKER_FEED": "quality", "WORKER_MAPPING": "canonical-v1",
                 "CONNECTOR_MODE": "private-dev", "AZURE_CLIENT_ID": "invented",
                 "WORKER_APPROVED_MANIFEST": "ab" * 32, "PRIVATE_DEV_SOURCE_SHA256": "ab" * 32}.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(private.activation, "load", lambda role: (
        {"sql": {"managed_identity_client_id": "invented"}}, None, None, None, None))
    monkeypatch.setattr(private.activation, "engine", lambda role: called.append("sql"))
    monkeypatch.setattr(private, "managed_identity_token", lambda identity: called.append("identity"))
    monkeypatch.setattr(private.orchestrator, "private_manifests", lambda: [{
        "transport": "file", "drive_id": "invented", "alias": "mixed",
        "download_hosts": ["invented.sharepoint.com"],
        "items": {r.source.alias: next(iter(r.source.items.values())) for r in fixtures(NOW)}
    }])
    with pytest.raises(ValueError, match="independent_manifest"):
        private.run("quality", NOW)
    with pytest.raises(ValueError, match="activation_blocked"):
        private.run("waste", NOW)
    assert not called


def test_timeout_and_failure_exit(session, monkeypatch, capsys):
    from worker import __main__ as main, private
    from worker.runner import Deadline
    from backend.microsoft.graph import GraphError
    with pytest.raises(GraphError, match="deadline_exceeded"):
        Deadline().wait(541)
    monkeypatch.setattr(private, "run", lambda *a: {"status": "failed", "failed": 1})
    assert main.main(["--mode", "private-dev", "--feed", "quality"]) == 1
    assert json.loads(capsys.readouterr().out)["status"] == "failed"


@pytest.mark.parametrize("feed", ["waste", "quality"])
def test_sql_minimum_and_excess_grants(feed):
    from backend.microsoft.deployment_check import permissions
    from test_private_deployment import Scalar

    common = {"connector_state", "connector_runs", "ingestion_runs", "source_versions",
              "source_heads", "ingestion_attempts", "ingestion_diagnostics"}
    waste = {"waste_reports", "waste_tags", "waste_tag_channels"}
    quality = {"quality_observations"}
    inserts = common | (quality if feed == "quality" else waste)
    reads = common | waste | quality | {"machine_intervals", "equipment", "defects",
                                        "configuration_versions", "alembic_version"}
    updates = {"connector_state", "connector_runs", "ingestion_runs", "source_heads"}

    class Probe:
        extra = None

        def execute(self, stmt, params=None):
            assert str(stmt).startswith("SELECT")
            if not params or "object" not in params:
                return Scalar(0)
            table = params["object"].split(".")[1]
            action = params["permission"]
            permitted = table in {"SELECT": reads, "INSERT": inserts, "UPDATE": updates}.get(action, set())
            return Scalar(int(permitted or (table, action) == self.extra))

    probe = Probe()
    assert permissions(probe, "ingest", worker_feed=feed)
    for pair in [("machine_intervals", "INSERT"), ("cases", "SELECT"), ("source_versions", "DELETE"),
                 ("waste_reports" if feed == "quality" else "quality_observations", "INSERT")]:
        probe.extra = pair
        assert not permissions(probe, "ingest", worker_feed=feed)


def test_worker_image_gate_rejects_blocking_and_mixed_evidence():
    from release.image_security import evaluate
    from release.worker_review import dependencies, smoke
    from test_image_security import SCAN, SBOM, COMMIT, IMAGE
    for severity in ("High", "Critical", "Unknown"):
        report = evaluate(dict(SCAN, matches=[{"vulnerability": {"severity": severity}}]),
                          SBOM, COMMIT, IMAGE, "private-worker")
        assert not report["policy_passed"] and report["production_authorized"] is False
    with pytest.raises(ValueError):
        evaluate(SCAN, SBOM, COMMIT, "sha256:" + "0" * 64, "private-worker")
    with pytest.raises(ValueError):
        smoke(lambda name: {"status": "success", "production_authorized": True})
    with pytest.raises(ValueError):
        dependencies("azure-functions==1.0 --hash=sha256:" + "0" * 64, [], {"dependencies": []})


def test_mocked_graph_only_requests_selected_feed_and_rechecks_revision(session):
    import httpx
    from backend.microsoft.orchestrator import readers
    synthetic = fixtures(NOW)
    manifests = [
        dict(transport="file", alias=r.source.alias, drive_id=r.source.alias,
             download_hosts=["invented.sharepoint.com"], items=r.source.items) for r in synthetic
    ]
    payload = synthetic[1].payload
    paths = []

    def handler(req):
        paths.append(req.url.path)
        if req.url.host == "invented.sharepoint.com":
            assert "Authorization" not in req.headers
            return httpx.Response(200, content=payload)
        assert req.headers["Authorization"] == "Bearer invented"
        item = dict(id="waste", eTag="r1", file={}, size=len(payload))
        if req.url.path.endswith("/delta"):
            return httpx.Response(200, json={"value": [item], "@odata.deltaLink": str(req.url) + "?page=2"})
        if req.url.path.endswith("/content"):
            return httpx.Response(302, headers={"Location": "https://invented.sharepoint.com/signed"})
        return httpx.Response(200, json=item)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        selected = readers(client, lambda: "invented", manifests)
        result = execute(session, selected, "waste", NOW)
        assert result["status"] == "success" and result["machines"] == 4
        assert len(paths) == 5 and all("quality" not in path for path in paths)
        assert sum(path.endswith("/items/waste") for path in paths) == 2
        with session.connect() as conn:
            assert conn.scalar(text("SELECT SUM(waste) FROM waste_reports")) == 10
            assert conn.scalar(text("SELECT COUNT(*) FROM quality_observations")) == 0


def test_worker_gate_requires_complete_job_inventory():
    from release.worker_gate import REQUIRED, prerequisites
    jobs = {name: {"result": "success"} for name in REQUIRED}
    jobs["image-security"] = {"result": "failure"}
    prerequisites(jobs, False)
    with pytest.raises(ValueError):
        prerequisites(jobs, True)
    for name in jobs:
        with pytest.raises(ValueError):
            prerequisites({k: v for k, v in jobs.items() if k != name}, False)
        with pytest.raises(ValueError):
            prerequisites({**jobs, name: {"result": "cancelled"}}, False)


def test_jobs_pair_excludes_legacy_and_rejects_changed_archives(tmp_path):
    from release.worker_pair import ARCHIVES, selection, verify
    from release.worker_review import checksum
    revision = "d" * 40
    files, scans = {}, {}
    for i, (role, name) in enumerate(ARCHIVES.items()):
        (tmp_path / name).write_text(role)
        files[name] = checksum(tmp_path / name)
        scans[role] = dict(commit=revision, image_id="sha256:" + str(i)*64, role=role,
                           severity_matches=dict(high=0, critical=0, unknown=0), policy_passed=True,
                           production_authorized=False, unknown_severity_review_required=False)
    private = dict(commit=revision, deployment_authorized=False, production_authorized=False,
                   files={**files, "functions-image.tar.gz": "a"*64},
                   images=dict(api=scans["private-api"]["image_id"], functions="sha256:" + "2"*64))
    worker = dict(commit=revision, runtime="jobs-synthetic", files=files,
                  image_id=scans["private-worker"]["image_id"], production_authorized=False)
    pair = selection(revision, private, worker, scans)
    receipt = dict(commit=revision, run_id="17", status="worker_engineering_review_passed",
                   functions_selected=False, production_authorized=False, deployment_authorized=False,
                   review_archives=pair)
    verify(tmp_path, receipt, revision, "17")
    for key, value in (("run_id", "18"), ("functions_selected", True), ("deployment_authorized", True)):
        with pytest.raises(ValueError):
            verify(tmp_path, {**receipt, key: value}, revision, "17")
    extra = tmp_path / "functions-image.tar.gz"
    extra.touch()
    with pytest.raises(ValueError):
        verify(tmp_path, receipt, revision, "17")
    extra.unlink()
    (tmp_path / "worker.tar.gz").write_text("changed")
    with pytest.raises(ValueError):
        verify(tmp_path, receipt, revision, "17")
    for role in ARCHIVES:
        bad = {**scans[role], "severity_matches": dict(high=0, critical=0, unknown=1)}
        with pytest.raises(ValueError):
            selection(revision, private, worker, {**scans, role: bad})


def test_explicit_state_cadence():
    args = ("--feed", "states", "--state-minutes", "15", "--mode")
    for mode in ("validate", "synthetic"):
        result = cli(*args, mode, APP_MODE="synthetic")
        assert result.returncode == 0
        assert json.loads(result.stdout)["machines"] == 4
    assert cli(*args, "private-dev", APP_MODE="private-dev").returncode != 0


def test_missing_state_span_is_not_accepted(monkeypatch):
    from worker.runner import validate
    from backend.microsoft.graph import GraphError
    monkeypatch.setenv("APP_MODE", "synthetic")
    readers = fixtures(NOW, 15)
    state = readers[-1]
    state.payload = json.dumps(json.loads(state.payload)[:-1]).encode()
    with pytest.raises(GraphError):
        validate(readers, "states")
    with sandbox() as engine:
        outcome = execute(engine, readers, "states", NOW, state_minutes=15)
        assert outcome["status"] == "failed" and outcome["accepted"] == 0
