"""Synthetic-only recovery rehearsal; no live database or deployment utility."""
import json
import os
import sqlite3
import sys
import tempfile
from contextlib import closing
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path

START = datetime(2020, 1, 1, tzinfo=timezone.utc)
EQ = "DEMO-01"
KEY = "synthetic-p2-recovery"


def guard():
    if os.getenv("APP_MODE") != "synthetic":
        raise RuntimeError("Explicit synthetic mode required")


def sha(path):
    with Path(path).open("rb") as stream:
        from hashlib import file_digest
        return file_digest(stream, "sha256").hexdigest()


def readonly(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise RuntimeError("Missing or unsafe source database")
    conn = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    conn.execute("PRAGMA query_only=ON")
    return conn


def enc(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"),
                      default=lambda x: {"bytes_hex": x.hex()} if isinstance(x, bytes) else repr(x))


def fingerprint(path):
    """Full schema + logical row multiset digest, not just row counts."""
    with closing(readonly(path)) as conn:
        conn.execute("BEGIN")
        if conn.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise RuntimeError("Database integrity check failed")
        if conn.execute("PRAGMA foreign_key_check").fetchone():
            raise RuntimeError("Foreign key check failed")
        schema = conn.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name").fetchall()
        tables = {}
        for entry in schema:
            if entry[0] != "table":
                continue
            name = entry[1]
            quoted = '"' + name.replace('"', '""') + '"'
            rows = sorted(enc(row) for row in conn.execute("SELECT * FROM " + quoted))
            tables[name] = {"rows": len(rows), "sha256": sha256(enc(rows).encode()).hexdigest()}
        return {"schema_sha256": sha256(enc(schema).encode()).hexdigest(), "tables": tables}


def backup(source, destination):
    guard()
    source, destination = Path(source), Path(destination)
    before = fingerprint(source)
    fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.close(fd)
    try:
        with closing(readonly(source)) as src, closing(sqlite3.connect(destination)) as dst:
            src.backup(dst)
        if before != fingerprint(destination) or before != fingerprint(source):
            raise RuntimeError("Backup logical reconciliation failed; quiesce writes")
        return {"backup_sha256": sha(destination), "logical": before}
    except BaseException:
        destination.unlink(missing_ok=True)
        raise


def restore(source, destination, receipt):
    guard()
    if sha(source) != receipt["backup_sha256"]:
        raise RuntimeError("Backup checksum mismatch")
    if fingerprint(source) != receipt["logical"]:
        raise RuntimeError("Backup logical fingerprint mismatch")
    result = backup(source, destination)
    if result["logical"] != receipt["logical"]:
        Path(destination).unlink()
        raise RuntimeError("Restore logical reconciliation failed")
    return result


def engine(path):
    from backend.db import build_engine
    return build_engine("sqlite:///" + str(Path(path).resolve()))


def principals():
    from backend.intelligence.cases import Principal
    return (Principal("p2-manager", "manager", frozenset({EQ})),
            Principal("p2-operator", "operator", frozenset({EQ})))


def inspect_domain(path, cid, changed=False):
    from backend.agents.service import read
    from backend.intelligence.cases import read_case
    from backend.intelligence.kpis import waste_kpis
    from sqlalchemy import text
    e = engine(path)
    try:
        _, operator = principals()
        session = read(e, operator, cid)
        case = read_case(e, operator, cid)
        assert case["status"] == ("escalated" if changed else "investigating")
        assert session["state"] == ("escalated" if changed else "question")
        kpi = waste_kpis(e, EQ, START, START + timedelta(hours=16))
        assert str(kpi["waste_percent"]) == "4.666667"
        with e.connect() as c:
            assert c.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == "0008"
            assert c.execute(text("SELECT COUNT(*) FROM waste_reports")).scalar_one() == (3 if changed else 2)
            assert c.execute(text("SELECT checkpoint FROM connector_state WHERE id=:key"),
                             {"key": KEY}).scalar_one() == ("v2" if changed else "v1")
    finally:
        e.dispose()


def prepare(root):
    guard()
    from backend.agents.service import advance
    from backend.intelligence.cases import command
    from backend.intelligence.targets import evaluate_window, publish_target
    from backend.microsoft.pipeline import finish, start
    path = root / "baseline.db"
    e = engine(path)
    try:
        manager, operator = principals()
        b = START + timedelta(hours=8)
        publish_target(e, manager, EQ, "defect_tag_percent", 2, START, defect_id="D-A")
        cid = evaluate_window(e, manager, EQ, START, b, as_of=b,
                              max_age=timedelta(days=1))[0]["case_id"]
        command(e, manager, cid, 1, "p2-assign", "assign", owner=operator.actor)
        command(e, operator, cid, 2, "p2-start", "start")
        advance(e, operator, cid, expected_version=0, expected_case_version=3,
                command_key="p2-session", operation="start")
        run, _ = start(e, KEY)
        finish(e, KEY, run, "success", None, "v1")
    finally:
        e.dispose()
    inspect_domain(path, cid)
    receipt = backup(path, root / "backup.db")
    restore(root / "backup.db", root / "candidate.db", receipt)
    (root / "receipt.json").write_text(enc({"case": cid, "backup": receipt}))
    return {"stage": "prepare", "status": "passed", "logical_tables": len(receipt["logical"]["tables"])}


def report_payload():
    from backend.ingestion.synthetic import waste_workbook
    c = START + timedelta(days=3)
    return waste_workbook([dict(id="p2-post-backup", equipment=EQ, start=c.isoformat(),
                                   end=(c + timedelta(hours=8)).isoformat(), production=100,
                                   waste=5, reported_rate=5, tags={"D-A": 5})])


def add_report(e, payload):
    from backend.ingestion.runtime import ingest
    return ingest(e, kind="waste", external_key="p2-post-backup", revision="1",
                  payload=payload, fmt="xlsx").status


def mutate(root):
    guard()
    from backend.agents.service import advance
    from backend.microsoft.pipeline import finish, start
    state = json.loads((root / "receipt.json").read_text())
    cid, receipt = state["case"], state["backup"]
    candidate = root / "candidate.db"
    assert fingerprint(candidate) == receipt["logical"]
    inspect_domain(candidate, cid)
    e = engine(candidate)
    try:
        payload = report_payload()
        (root / "replay-source.xlsx").write_bytes(payload)
        assert add_report(e, payload) == "accepted"
        assert add_report(e, payload) == "duplicate"
        _, operator = principals()
        advance(e, operator, cid, expected_version=1, expected_case_version=3,
                command_key="p2-unknown", operation="ask", observation="Synthetic unknown question")
        advance(e, operator, cid, expected_version=2, expected_case_version=3,
                command_key="p2-escalate", operation="escalate", observation="Synthetic rollback exercise")
        run, checkpoint = start(e, KEY)
        assert checkpoint == "v1"
        finish(e, KEY, run, "success", None, "v2")
    finally:
        e.dispose()
    inspect_domain(candidate, cid, changed=True)
    state["candidate_logical"] = fingerprint(candidate)
    assert state["candidate_logical"] != receipt["logical"]
    restore(root / "backup.db", root / "restored.db", receipt)
    (root / "receipt.json").write_text(enc(state))
    return {"stage": "simulated_candidate_failure", "status": "passed", "candidate_retained": True}


def verify_rollback(root):
    guard()
    state = json.loads((root / "receipt.json").read_text())
    cid, receipt = state["case"], state["backup"]
    restored = root / "restored.db"
    assert fingerprint(restored) == fingerprint(root / "baseline.db") == receipt["logical"]
    assert sha(root / "backup.db") == receipt["backup_sha256"]
    assert fingerprint(root / "candidate.db") == state["candidate_logical"]
    inspect_domain(restored, cid)
    inspect_domain(root / "candidate.db", cid, changed=True)
    # Rehearse controlled replay on a fourth copy. Never mutate the restored recovery point.
    replay = root / "replay.db"
    backup(restored, replay)
    e = engine(replay)
    try:
        payload = (root / "replay-source.xlsx").read_bytes()
        assert add_report(e, payload) == "accepted"
        assert add_report(e, payload) == "duplicate"
    finally:
        e.dispose()
    assert fingerprint(restored) == receipt["logical"]
    return {"stage": "rollback_validation", "status": "passed", "schema": "0008",
            "kpi": "4.666667", "logical_tables": len(receipt["logical"]["tables"]),
            "full_content_match": True, "backup_checksum_verified": True,
            "case_session_checkpoint_restored": True, "candidate_retained": True,
            "replay_idempotent": True, "production_authorized": False}


def run_local():
    guard()
    from alembic import command
    from alembic.config import Config
    from backend.seed import seed
    previous = os.environ.get("DATABASE_URL")
    try:
        with tempfile.TemporaryDirectory(prefix="p2-synthetic-") as tmp:
            root = Path(tmp)
            url = "sqlite:///" + str(root / "baseline.db")
            os.environ["DATABASE_URL"] = url
            command.upgrade(Config("alembic.ini"), "head")
            seed(url)
            prepare(root)
            mutate(root)
            return verify_rollback(root)
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous


if __name__ == "__main__":
    stages = {"prepare": prepare, "mutate": mutate, "verify": verify_rollback}
    if len(sys.argv) == 2 and sys.argv[1] == "local":
        print(json.dumps(run_local(), indent=2))
    elif len(sys.argv) == 3 and sys.argv[1] in stages and sys.argv[2] == "/data":
        print(json.dumps(stages[sys.argv[1]](Path("/data")), indent=2))
    else:
        raise SystemExit("Use local or a synthetic disposable container stage at /data")
