"""Disposable local SQLite migration/backup/restore rehearsal; never a live DB utility."""
import json
import os
import sqlite3
import tempfile
from pathlib import Path
from contextlib import closing
from hashlib import sha256
from alembic.config import Config
from alembic import command
from backend.seed import seed
from backend.db import build_engine
from backend.intelligence.kpis import waste_kpis
from datetime import datetime,timezone

def snapshot(path):
    with closing(sqlite3.connect(path)) as conn:
        assert conn.execute("PRAGMA integrity_check").fetchone()==("ok",)
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
        version=conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        return {"schema":version,"equipment":conn.execute("SELECT COUNT(*) FROM equipment").fetchone()[0],
                "waste_reports":conn.execute("SELECT COUNT(*) FROM waste_reports").fetchone()[0],
                "sources":conn.execute("SELECT COUNT(*) FROM source_heads").fetchone()[0]}

def backup(source,destination):
    if destination.exists():
        raise RuntimeError("Refuse to overwrite backup")
    with closing(sqlite3.connect(source)) as src,closing(sqlite3.connect(destination)) as dst:
        src.backup(dst)
    if snapshot(source)!=snapshot(destination):
        raise RuntimeError("Backup reconciliation failed")

def run():
    if os.getenv("APP_MODE","synthetic")!="synthetic":
        raise RuntimeError("Local synthetic rehearsal only")
    original=os.environ.get("DATABASE_URL")
    try:
        with tempfile.TemporaryDirectory(prefix="release-rehearsal-") as tmp:
            root=Path(tmp)
            live,copy,restored=(root/name for name in ("candidate.db","before.db","restored.db"))
            os.environ["DATABASE_URL"]="sqlite:///"+str(live)
            command.upgrade(Config("alembic.ini"),"0006")
            seed()
            before=snapshot(live)
            backup(live,copy)
            checksum=sha256(copy.read_bytes()).hexdigest()
            command.upgrade(Config("alembic.ini"),"head")
            after=snapshot(live)
            assert after["schema"]=="0007" and before["schema"]=="0006"
            assert {k:v for k,v in before.items() if k!="schema"}=={k:v for k,v in after.items() if k!="schema"}
            with closing(sqlite3.connect(live)) as conn:
                conn.execute("UPDATE equipment SET name='synthetic changed after migration'")
                conn.commit()
            assert sha256(copy.read_bytes()).hexdigest()==checksum
            backup(copy,restored)
            assert snapshot(restored)==before
            with closing(sqlite3.connect(restored)) as conn:
                assert conn.execute("SELECT name FROM equipment WHERE id='DEMO-01'").fetchone()==("Demo machine",)
            # Restore is a separate database, never overwrite the original; re-upgrade and check domain values.
            os.environ["DATABASE_URL"]="sqlite:///"+str(restored)
            command.upgrade(Config("alembic.ini"),"head")
            e=build_engine()
            try:
                result=waste_kpis(e,"DEMO-01",datetime(2020,1,1,tzinfo=timezone.utc),datetime(2020,1,1,16,tzinfo=timezone.utc))
                assert str(result["waste_percent"])=="4.666667"
            finally:
                e.dispose()
            return {"mode":"synthetic_local_sqlite","before":before,"upgraded":after,"restored":before,
                    "reupgraded":snapshot(restored),"backup_sha256":checksum,"kpi":"4.666667","status":"passed",
                    "production_restore_validated":False}
    finally:
        if original is None:
            os.environ.pop("DATABASE_URL",None)
        else:
            os.environ["DATABASE_URL"]=original

if __name__=="__main__":
    print(json.dumps(run(),indent=2))
