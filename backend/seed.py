"""Seed invented fixtures using the ingestion pipeline; local SQLite only."""
import json
import os
from pathlib import Path
from sqlalchemy import MetaData, Table, select
from backend.db import build_engine
from backend.agents.library import install_demo_library
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import json_bytes, waste_workbook

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures/synthetic/sources.json"

def seed(url=None):
    if os.getenv("APP_MODE", "synthetic") != "synthetic":
        raise RuntimeError("Synthetic seed disabled outside demo")
    engine = build_engine(url)
    try:
        if engine.dialect.name != "sqlite":
            raise RuntimeError("Synthetic seed only permitted on local SQLite")
        data = json.loads(FIXTURES.read_bytes())
        md = MetaData()
        with engine.begin() as conn:
            def put(table, **row):
                t = Table(table, md, autoload_with=conn)
                if conn.execute(select(t.c.id).where(t.c.id == row["id"])).first() is None:
                    conn.execute(t.insert().values(**row))
            put("equipment", id="DEMO-01", code="DEMO-01", name="Demo machine")
            for code in ("D-A", "D-B"):
                put("defects", id=code, code=code, name="Demo " + code)
            install_demo_library(conn)
        for kind in ("quality", "waste", "states"):
            key = "synthetic-" + kind
            with engine.connect() as conn:
                heads = Table("source_heads", MetaData(), autoload_with=conn)
                if conn.execute(select(heads.c.source_id).where(heads.c.source_kind == kind, heads.c.external_key == key)).first():
                    continue
            payload = waste_workbook(data[kind]) if kind == "waste" else json_bytes(data[kind])
            result = ingest(engine, kind=kind, external_key=key, revision="1", payload=payload, fmt="xlsx" if kind == "waste" else "json")
            if result.status not in {"accepted", "duplicate"}:
                raise RuntimeError("Synthetic seed rejected; inspect ingestion diagnostics")
    finally:
        engine.dispose()

if __name__ == "__main__":
    seed()
    if os.getenv("DEMO_HISTORY_ENABLED") == "1":
        from backend.ingestion.history import seed_history
        seed_history()
