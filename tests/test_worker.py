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
