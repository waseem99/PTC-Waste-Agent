"""Exercise the packaged entry point on disposable SQLite, including restarts."""
import subprocess
import sys

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from backend.ingestion.history import seed_history
from backend.main import create_app
from backend.seed import seed


@pytest.fixture
def demo(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'four.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("APP_MODE", "synthetic")
    for key in ("DEMO_WRITE_ENABLED", "DEMO_HISTORY_ENABLED", "DEMO_MACHINE_PREFIX"):
        monkeypatch.delenv(key, raising=False)
    command.upgrade(Config("alembic.ini"), "head")
    with TestClient(create_app(url, "no-ui")) as client:
        yield client


def boot():
    subprocess.run([sys.executable, "-m", "backend.seed"], check=True)


def test_four_machines_restart_and_filter(demo, monkeypatch):
    boot()
    boot()
    with pytest.raises(RuntimeError, match="separate synthetic volume"):
        seed_history()
    assert demo.get("/api/v1/demo-summary").json()["counts"] == {
        "equipment": 4, "quality_observations": 256, "waste_reports": 64, "machine_intervals": 12}
    assert demo.get("/api/v1/workspace").json()["write_enabled"] is False
    monkeypatch.setenv("DEMO_MACHINE_PREFIX", "LINE")
    machines = demo.get("/api/v1/equipment").json()
    assert [m["name"] for m in machines] == ["LINE1", "LINE2", "LINE3", "LINE4"]
    seen = set()
    for i, (production, waste) in enumerate([(1500, 70), (1800, 54), (2000, 110), (2400, 60)], 1):
        m = machines[i - 1]
        assert m["id"] == m["code"] == f"DEMO-{i:02d}"
        params = dict(equipment_id=m["id"], start=m["first_report"], end=m["last_report"])
        k = demo.get("/api/v1/kpis", params=params).json()
        q = demo.get("/api/v1/quality", params=params).json()
        assert k["equipment_id"] == q["equipment_id"] == m["id"]
        assert k["complete"] and len(k["reports"]) == 16
        assert (k["production"], k["waste"]) == (production, waste)
        assert q["quality"]["observations"] == 64
        assert float(q["machine"]["mtbf_hours"]) == 16 - i / 4
        sources = k["source_ids"] + q["quality"]["source_ids"] + q["machine"]["source_ids"]
        assert len(set(sources)) == 3 and seen.isdisjoint(sources)
        seen.update(sources)
        params["end"] = "2020-01-01T00:15:00Z"
        assert demo.get("/api/v1/quality", params=params).json()["quality"]["observations"] == 1
        params["end"] = "2020-01-01T01:00:00Z"
        assert len(demo.get("/api/v1/kpis", params=params).json()["reports"]) == 1
    monkeypatch.setenv("DEMO_MACHINE_PREFIX", "<script>")
    assert demo.get("/api/v1/equipment").json()[0]["name"] == "Machine 1"


def test_legacy_volume_cannot_mix_with_fleet(demo):
    seed()
    with pytest.raises(subprocess.CalledProcessError):
        boot()
    assert demo.get("/api/v1/demo-summary").json()["counts"]["equipment"] == 1
