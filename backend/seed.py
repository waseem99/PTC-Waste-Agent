"""Deterministic synthetic seed; never point at a live database."""
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
from sqlalchemy import MetaData, Table, select
from backend.db import build_engine

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures/synthetic/sources.json"

def timestamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))

def seed(url=None):
    if os.getenv("APP_MODE", "synthetic") != "synthetic":
        raise RuntimeError("Synthetic seed disabled outside demo")
    engine = build_engine(url)
    if engine.dialect.name != "sqlite":
        raise RuntimeError("Synthetic seed only permitted on local SQLite")
    raw = FIXTURES.read_bytes()
    data = json.loads(raw)
    md = MetaData()
    with engine.begin() as conn:
        def put(table, **row):
            t = Table(table, md, autoload_with=conn)
            if conn.execute(select(t.c.id).where(t.c.id == row["id"])).first() is None:
                conn.execute(t.insert().values(**row))
        put("equipment", id="DEMO-01", code="DEMO-01", name="Demo machine")
        for code in ("D-A", "D-B"):
            put("defects", id=code, code=code, name="Demo " + code)
        for kind in ("quality", "waste", "states"):
            run = "run-" + kind
            source = "src-" + kind
            put("ingestion_runs", id=run, source_kind=kind, status="valid", parser_version="demo-1", started_at=timestamp("2020-01-01T00:00:00Z"))
            put("source_versions", id=source, run_id=run, source_kind=kind, external_key="synthetic-" + kind, revision="1", sha256=hashlib.sha256(raw).hexdigest(), validation_status="valid")
        for item in data["quality"]:
            put("quality_observations", id=item["id"], source_id="src-quality", equipment_id=item["equipment"], defect_id=item["defect"], external_key=item["id"], observed_at=timestamp(item["timestamp"]), quantity=item["quantity"])
        for item in data["waste"]:
            put("waste_reports", id=item["id"], source_id="src-waste", equipment_id=item["equipment"], starts_at=timestamp(item["start"]), ends_at=timestamp(item["end"]), production=item["production"], waste=item["waste"], reported_rate=item["reported_rate"])
            for defect, qty in item["tags"].items():
                put("waste_tags", id=item["id"]+"-"+defect, report_id=item["id"], defect_id=defect, quantity=qty)
        for item in data["states"]:
            put("machine_intervals", id=item["id"], source_id="src-states", equipment_id=item["equipment"], starts_at=timestamp(item["start"]), ends_at=timestamp(item["end"]), state=item["state"])
    engine.dispose()

if __name__ == "__main__":
    seed()
