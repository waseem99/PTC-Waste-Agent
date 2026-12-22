"""Seed invented fixtures using the ingestion pipeline; local SQLite only."""
import json
import os
from pathlib import Path
from sqlalchemy import MetaData, Table, select
from backend.db import build_engine
from backend.agents.library import install_demo_library
from backend.ingestion.fleet import PROFILES, records
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import json_bytes, waste_workbook

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures/synthetic/sources.json"

def _ingest_sources(engine, prefix, data):
    for kind in ("quality", "waste", "states"):
        key = prefix + kind
        with engine.connect() as conn:
            heads = Table("source_heads", MetaData(), autoload_with=conn)
            if conn.execute(select(heads.c.source_id).where(heads.c.source_kind == kind, heads.c.external_key == key)).first():
                continue
        payload = waste_workbook(data[kind]) if kind == "waste" else json_bytes(data[kind])
        result = ingest(engine, kind=kind, external_key=key, revision="1", payload=payload, fmt="xlsx" if kind == "waste" else "json")
        if result.status not in {"accepted", "duplicate"}:
            raise RuntimeError("Synthetic seed rejected; inspect ingestion diagnostics")


def seed(url=None, *, profile="unit"):
    """Keep the small original fixture for unit tests and the history workflow."""
    if profile not in {"unit", "history", "fleet"}:
        raise ValueError("Unknown synthetic profile")
    if os.getenv("APP_MODE", "synthetic") != "synthetic":
        raise RuntimeError("Synthetic seed disabled outside demo")
    engine = build_engine(url)
    try:
        if engine.dialect.name != "sqlite":
            raise RuntimeError("Synthetic seed only permitted on local SQLite")
        machines = {"unit": (), "history": ("DEMO-03", "DEMO-04"), "fleet": tuple(PROFILES)}[profile]
        md = MetaData()
        with engine.begin() as conn:
            def put(table, **row):
                t = Table(table, md, autoload_with=conn)
                if conn.execute(select(t.c.id).where(t.c.id == row["id"])).first() is None:
                    conn.execute(t.insert().values(**row))
            e = Table("equipment", md, autoload_with=conn)
            expected = {key: "Machine " + key[-1] for key in machines}
            if profile != "fleet":
                expected["DEMO-01"] = "Demo machine"
            if profile == "history":
                expected["DEMO-02"] = "Five-month synthetic history"
            if any(expected.get(key) != name for key, name in conn.execute(select(e.c.id, e.c.name))):
                raise RuntimeError("Incompatible synthetic profile. Use a fresh SQLite volume.")
            for key, name in expected.items():
                put("equipment", id=key, code=key, name=name)
            for code in ("D-A", "D-B"):
                put("defects", id=code, code=code, name="Demo " + code)
            install_demo_library(conn)
        if profile != "fleet":
            _ingest_sources(engine, "synthetic-", json.loads(FIXTURES.read_bytes()))
        if profile == "history":
            from backend.ingestion.history import seed_history
            seed_history(url)
        for equipment in machines:
            _ingest_sources(engine, f"fleet-{equipment}-", records(equipment))
    finally:
        engine.dispose()

if __name__ == "__main__":
    seed(profile="history" if os.getenv("DEMO_HISTORY_ENABLED") == "1" else "fleet")
