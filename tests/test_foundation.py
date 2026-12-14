import json
from pathlib import Path
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from backend.db import build_engine
from backend.main import create_app
from backend.seed import seed

@pytest.fixture
def migrated(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'test.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("APP_MODE", "synthetic")
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")
    return url, cfg

def test_migration_roundtrip(migrated):
    url, cfg = migrated
    engine = build_engine(url)
    assert {"equipment", "cases", "source_versions", "audit_events"} <= set(inspect(engine).get_table_names())
    command.downgrade(cfg, "base")
    assert "equipment" not in inspect(engine).get_table_names()
    command.upgrade(cfg, "head")
    assert "equipment" in inspect(engine).get_table_names()

def test_seed_and_read_api(migrated):
    url, _ = migrated
    seed(url)
    seed(url)
    with TestClient(create_app(url, "nonexistent-ui")) as client:
        assert client.get("/api/v1/health").json() == {"status": "ok", "mode": "synthetic"}
        assert client.get("/api/v1/demo-summary").json()["counts"] == {"equipment": 1, "quality_observations": 2, "waste_reports": 2, "machine_intervals": 4}
    expected = json.loads(Path("fixtures/synthetic/sources.json").read_text())["expected"]
    with build_engine(url).connect() as conn:
        p, w = conn.execute(text("SELECT SUM(production), SUM(waste) FROM waste_reports")).one()
        assert (p, w) == (expected["production"], expected["waste"])
        assert 100*w/p == pytest.approx(expected["weighted_waste_percent"])
        assert dict(conn.execute(text("SELECT defect_id, SUM(quantity) FROM waste_tags GROUP BY defect_id")).all()) == expected["tag_totals"]
        assert conn.execute(text("SELECT SUM(quantity) FROM quality_observations")).scalar_one() == expected["quality_quantity"]

def test_grain_and_foreign_key(migrated):
    url, _ = migrated
    seed(url)
    engine = build_engine(url)
    with engine.connect() as conn:
        report = conn.execute(text("SELECT id FROM waste_reports WHERE external_key = 'w-1'")).scalar_one()
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(text("INSERT INTO waste_tags (id,report_id,defect_id,quantity) VALUES ('dup',:report,'D-A',1)"), {"report": report})
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(text("INSERT INTO waste_tags (id,report_id,defect_id,quantity) VALUES ('bad','missing','D-A',1)"))
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(text("INSERT INTO waste_tags (id,report_id,defect_id,quantity) VALUES ('bad',:report,'D-A',-1)"), {"report": report})

def test_missing_schema_and_live_guard(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'empty.db'}"
    with TestClient(create_app(url, "nonexistent-ui")) as client:
        assert client.get("/api/v1/health").status_code == 503
    monkeypatch.setenv("APP_MODE", "live")
    with pytest.raises(RuntimeError):
        create_app(url)
    with pytest.raises(RuntimeError):
        seed(url)
