import copy
import json
from io import BytesIO
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import pytest
from alembic import command
from alembic.config import Config
from openpyxl import Workbook
from sqlalchemy import text
from backend.db import build_engine
from backend.ingestion.adapters import Mapping
from backend.ingestion.runtime import ingest, active_facts, tables
from backend.ingestion.synthetic import json_bytes, waste_workbook
from backend.seed import seed
from backend.main import create_app
from fastapi.testclient import TestClient

@pytest.fixture
def db(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'ingestion.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("APP_MODE", "synthetic")
    command.upgrade(Config("alembic.ini"), "head")
    seed(url)
    engine = build_engine(url)
    yield engine, url
    engine.dispose()

@pytest.fixture
def data():
    return json.loads(Path("fixtures/synthetic/sources.json").read_text())

def submit(db, kind, rows, revision="2", prev="1", key=None, mapping=None, raw=None, fmt=None):
    fmt = fmt or ("xlsx" if kind == "waste" else "json")
    payload = raw if raw is not None else (waste_workbook(rows) if fmt == "xlsx" else json_bytes(rows))
    return ingest(db[0], kind=kind, external_key=key or "synthetic-" + kind,
                  revision=revision, expected_previous=prev, payload=payload, fmt=fmt, mapping=mapping)

def codes(result):
    return {d.code for d in result.diagnostics}

def current(db, kind):
    with db[0].connect() as conn:
        return list(conn.execute(active_facts(tables(conn), kind)).mappings())

def scalar(db, sql, params=None):
    with db[0].connect() as conn:
        return conn.execute(text(sql), params or {}).scalar_one()

def test_seed_through_all_three_adapters(db):
    assert [len(current(db, kind)) for kind in ("quality", "waste", "states")] == [2, 2, 4]
    assert scalar(db, "SELECT COUNT(*) FROM ingestion_attempts") == 3
    assert scalar(db, "SELECT COUNT(*) FROM source_heads") == 3
    assert sum(x["production"] for x in current(db, "waste")) == 1500
    assert scalar(db, "SELECT SUM(quantity) FROM waste_tag_channels") == 70
    seed(db[1])
    assert scalar(db, "SELECT COUNT(*) FROM ingestion_attempts") == 3

def test_waste_replacement_and_replay_preserve_history(db, data):
    changed = copy.deepcopy(data["waste"])
    changed[0]["waste"] = 45
    payload = waste_workbook(changed)
    result = submit(db, "waste", changed, raw=payload)
    assert result.status == "accepted"
    assert {"reported_rate_difference", "tag_total_difference"} <= codes(result)
    assert sum(x["waste"] for x in current(db, "waste")) == 75
    assert scalar(db, "SELECT COUNT(*) FROM waste_reports") == 4
    again = submit(db, "waste", changed, raw=payload)
    assert again.status == "duplicate"
    changed[0]["waste"] = 46
    conflict = submit(db, "waste", changed)
    assert conflict.status == "rejected" and "revision_content_conflict" in codes(conflict)
    stale = submit(db, "waste", changed, revision="3", prev="1")
    assert stale.status == "rejected" and "stale_predecessor" in codes(stale)
    seed(db[1])
    assert sum(x["waste"] for x in current(db, "waste")) == 75
    with TestClient(create_app(db[1], "nonexistent-ui")) as client:
        assert client.get("/api/v1/demo-summary").json()["counts"]["waste_reports"] == 2

def test_invalid_waste_keeps_current_and_diagnostics(db, data):
    changed = copy.deepcopy(data["waste"])
    changed[1]["production"] = -1
    result = submit(db, "waste", changed)
    assert result.status == "rejected" and "invalid_count" in codes(result)
    assert scalar(db, "SELECT COUNT(*) FROM waste_reports") == 2
    assert scalar(db, "SELECT validation_status FROM source_versions WHERE id=:id", {"id": result.source_id}) == "rejected"
    assert scalar(db, "SELECT COUNT(*) FROM ingestion_diagnostics WHERE run_id=:id AND severity='error'", {"id": result.run_id}) == 1
    assert scalar(db, "SELECT length(sha256) FROM ingestion_attempts WHERE run_id=:id", {"id": result.run_id}) == 64
    corrected = submit(db, "waste", data["waste"], revision="3", prev="1")
    assert corrected.status == "accepted"

def test_optional_tags_and_zero_denominator(db, data):
    rows = copy.deepcopy(data["waste"])
    rows[0]["production"], rows[0]["waste"] = 0, 0
    result = submit(db, "waste", rows, raw=waste_workbook(rows, include_tags=False))
    assert result.status == "accepted"
    assert {"zero_denominator", "tags_unavailable"} <= codes(result)
    assert all(not r["tags_available"] for r in current(db, "waste"))
    assert scalar(db, "SELECT COUNT(*) FROM waste_tags WHERE report_id IN (SELECT w.id FROM waste_reports w JOIN source_heads h ON h.source_id=w.source_id)") == 0

def make_book(sheet, headers, rows):
    book = Workbook()
    ws = book.active
    ws.title = sheet
    ws.append(headers)
    for row in rows:
        ws.append(row)
    stream = BytesIO()
    book.save(stream)
    book.close()
    return stream.getvalue()

def test_channels_stored_separately_without_denominator_duplication(db):
    book = Workbook()
    ws = book.active
    ws.title = "Reports"
    ws.append(("id", "equipment", "start", "end", "production", "waste", "reported_rate"))
    ws.append(("new", "DEMO-01", "2020-01-01T00:00:00Z", "2020-01-01T08:00:00Z", 100, 10, 10))
    ts = book.create_sheet("Tags")
    ts.append(("report_id", "defect", "quantity", "channel"))
    ts.append(("new", "D-A", 4, "A"))
    ts.append(("new", "D-A", 6, "B"))
    stream = BytesIO()
    book.save(stream)
    book.close()
    result = submit(db, "waste", [], raw=stream.getvalue())
    assert result.status == "accepted"
    assert len(current(db, "waste")) == 1
    assert current(db, "waste")[0]["production"] == 100
    assert scalar(db, "SELECT SUM(quantity) FROM waste_tags WHERE report_id IN (SELECT id FROM waste_reports WHERE source_id=:s)", {"s": result.source_id}) == 10
    assert scalar(db, "SELECT COUNT(*) FROM waste_tag_channels c JOIN waste_tags t ON t.id=c.tag_id JOIN waste_reports w ON w.id=t.report_id WHERE w.source_id=:s", {"s": result.source_id}) == 2

def test_waste_formula_and_malformed_file_rejected(db, data):
    rows = copy.deepcopy(data["waste"])
    rows[0]["production"] = "=1+1"
    assert "formula_not_allowed" in codes(submit(db, "waste", rows))
    assert "invalid_workbook" in codes(submit(db, "waste", [], revision="3", raw=b"not a workbook"))
    assert len(current(db, "waste")) == 2

def test_quality_update_mapping_product_and_unknown_fields(db, data):
    rows = copy.deepcopy(data["quality"])
    rows[0].update(equipment="EXT", defect="X", product="SYNTHETIC-P", unexpected="ignored", quantity=25)
    result = submit(db, "quality", rows, mapping=Mapping(equipment={"EXT":"DEMO-01"}, defects={"X":"D-A"}))
    assert result.status == "accepted" and "unknown_fields" in codes(result)
    assert sum(r["quantity"] for r in current(db, "quality")) == 33
    assert any(r["product_code"] == "SYNTHETIC-P" for r in current(db, "quality"))
    assert scalar(db, "SELECT COUNT(*) FROM quality_observations") == 4

@pytest.mark.parametrize("change,code", [
    ({"defect":"UNMAPPED"}, "unmapped_defect"),
    ({"equipment":"UNMAPPED"}, "unmapped_equipment"),
    ({"timestamp":"2020-01-01T01:00:00"}, "timestamp_requires_offset"),
    ({"quantity":None}, "invalid_count"),
    ({"quantity":True}, "invalid_count"),
])
def test_quality_invalid_record_quarantines_full_snapshot(db, data, change, code):
    rows = copy.deepcopy(data["quality"])
    rows[1].update(change)
    result = submit(db, "quality", rows)
    assert result.status == "rejected" and code in codes(result)
    assert sum(r["quantity"] for r in current(db, "quality")) == 20

def test_duplicate_quality_and_cross_source_duplicate(db, data):
    rows = data["quality"]
    assert "duplicate_record_id" in codes(submit(db, "quality", rows + [rows[0]]))
    assert "cross_source_duplicate" in codes(submit(db, "quality", rows, key="other", revision="1", prev=None))
    assert len(current(db, "quality")) == 2

def test_quality_xlsx(db):
    payload = make_book("Quality", ["id","equipment","defect","timestamp","quantity","product"],
                        [["new","DEMO-01","D-A","2020-01-01T03:00:00+01:00",7,"P"]])
    result = submit(db, "quality", [], raw=payload, fmt="xlsx")
    assert result.status == "accepted"
    row = current(db, "quality")[0]
    assert row["observed_at"].hour == 2 and row["product_code"] == "P"

def test_states_gaps_unknown_and_mapping(db, data):
    rows = copy.deepcopy(data["states"][:2])
    rows[1].update(start="2020-01-01T03:30:00Z", end="2020-01-01T04:00:00Z", state="X", duration_seconds=1800)
    result = submit(db, "states", rows, mapping=Mapping(states={"RUN":"RUN","X":"UNKNOWN"}))
    assert result.status == "accepted"
    assert {"interval_gap","unknown_state"} <= codes(result)
    assert len(current(db, "states")) == 2
    assert any(r["reported_duration_seconds"] == 1800 and r["source_state"] == "X" for r in current(db, "states"))

@pytest.mark.parametrize("change,code",[
    ({"start":"2020-01-01T02:00:00Z"}, "overlapping_intervals"),
    ({"end":"2020-01-01T02:00:00Z"}, "invalid_interval"),
    ({"state":None}, "invalid_identifier"),
    ({"state":"BAD"}, "unmapped_state"),
    ({"duration_seconds":1}, "duration_mismatch"),
])
def test_bad_machine_intervals_rejected(db, data, change, code):
    rows = copy.deepcopy(data["states"])
    rows[1].update(change)
    result = submit(db, "states", rows)
    assert result.status == "rejected" and code in codes(result)
    assert len(current(db, "states")) == 4

def test_cross_source_state_overlap(db, data):
    result = submit(db, "states", data["states"], key="other-states", revision="1", prev=None)
    assert result.status == "rejected" and "cross_source_overlap" in codes(result)

def test_competing_revisions_and_older_replay(db, data):
    rows = copy.deepcopy(data["quality"])
    rows[0]["quantity"] = 33
    payload = json_bytes(rows)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: submit(db, "quality", rows, raw=payload), range(2)))
    assert sorted(r.status for r in results) == ["accepted", "duplicate"]
    rows[0]["quantity"] = 44
    assert submit(db, "quality", rows, revision="3", prev="2").status == "accepted"
    assert submit(db, "quality", [], raw=payload).status == "duplicate"
    assert sum(r["quantity"] for r in current(db, "quality")) == 52

def test_live_guard_and_destructive_downgrade_guard(db, data, monkeypatch):
    with pytest.raises(RuntimeError, match="Downgrade"):
        command.downgrade(Config("alembic.ini"), "0001")
    monkeypatch.setenv("APP_MODE", "live")
    with pytest.raises(RuntimeError, match="synthetic"):
        submit(db, "quality", data["quality"])


def test_percent_formatted_workbook_rejected(db):
    book = Workbook()
    ws = book.active
    ws.title = "Reports"
    ws.append(("id", "equipment", "start", "end", "production", "waste", "reported_rate"))
    ws.append(("new", "DEMO-01", "2020-01-01T00:00:00Z", "2020-01-01T08:00:00Z", 100, 4, 0.04))
    ws["G2"].number_format = "0.00%"
    stream = BytesIO()
    book.save(stream)
    book.close()
    result = submit(db, "waste", [], raw=stream.getvalue())
    assert result.status == "rejected" and "ambiguous_percent_format" in codes(result)
    assert len(current(db, "waste")) == 2

def test_rollback_after_partial_database_write(db, data, monkeypatch):
    from sqlalchemy.exc import IntegrityError
    from backend.ingestion import runtime
    original = runtime.write_facts
    def injected(conn, tables, kind, source, rows):
        original(conn, tables, kind, source, rows[:1])
        raise IntegrityError("synthetic injected write failure", {}, Exception("constraint"))
    monkeypatch.setattr(runtime, "write_facts", injected)
    result = submit(db, "quality", data["quality"])
    assert result.status == "rejected" and "integrity_constraint" in codes(result)
    assert scalar(db, "SELECT COUNT(*) FROM quality_observations") == 2
    assert scalar(db, "SELECT COUNT(*) FROM quality_observations WHERE source_id=:s", {"s": result.source_id}) == 0
    assert len(current(db, "quality")) == 2

def test_states_xlsx(db):
    payload = make_book("States", ["id","equipment","start","end","state","duration_seconds"],
                        [["m-new","DEMO-01","2020-01-01T00:00:00Z","2020-01-01T01:00:00Z","RUN",3600]])
    result = submit(db, "states", [], raw=payload, fmt="xlsx")
    assert result.status == "accepted"
    assert current(db, "states")[0]["reported_duration_seconds"] == 3600

def test_distinct_concurrent_revisions_cannot_both_win(db, data):
    rows = data["quality"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda rev: submit(db, "quality", rows, revision=rev), ["2","3"]))
    assert sorted(x.status for x in results) == ["accepted","rejected"]
    assert any("stale_predecessor" in codes(x) for x in results)
    assert len(current(db, "quality")) == 2


@pytest.mark.parametrize("broken", [b"not a workbook", b"PK"])
def test_delayed_corrected_waste_after_corrupt_batch_and_restart(db, data, broken):
    rows = data["waste"]
    def send(rev, prev, payload):
        return submit(db, "waste", [], revision=rev, prev=prev, raw=payload, fmt="xlsx")
    encode = waste_workbook
    rows[0]["waste"] = 44
    second = encode(rows)
    rows[0]["waste"] = 48
    third = encode(rows)
    assert send("2", "1", second).status == "accepted"
    assert send("corrupt", "2", broken).status == "rejected"
    assert sum(r["waste"] for r in current(db, "waste")) == 74
    assert send("3", "2", third).status == "accepted"
    db[0].dispose()
    assert send("2", "1", second).status == "duplicate"
    assert "stale_predecessor" in codes(send("late", "1", second))
    assert send("3", "2", third).status == "duplicate"
    assert sum(r["waste"] for r in current(db, "waste")) == 78
    assert len(current(db, "quality")) == 2
    assert len(current(db, "states")) == 4
    with TestClient(create_app(db[1], "no-ui")) as client:
        params = dict(equipment_id="DEMO-01", start=rows[0]["start"], end=rows[1]["end"])
        result = client.get("/api/v1/kpis", params=params).raise_for_status().json()
        assert result["complete"] and result["waste"] == 78 and result["production"] == 1500
        assert result["waste_percent"] is None and "latest_source_rejected" in result["warnings"]
        accepted = send("4", "3", third)
        assert accepted.status == "accepted"
        result = client.get("/api/v1/kpis", params=params).raise_for_status().json()
        assert float(result["waste_percent"]) == 5.2 and result["source_ids"] == [accepted.source_id]


def test_quality_late_revision_replay_isolated_from_waste(db, data):
    rows = data["quality"]
    rows[0]["quantity"] = 30
    second = json_bytes(rows)
    assert submit(db, "quality", [], raw=second).status == "accepted"
    assert submit(db, "quality", [], revision="bad", prev="2", raw=b"[{").status == "rejected"
    rows[0]["quantity"] = 40
    assert submit(db, "quality", rows, revision="3", prev="2").status == "accepted"
    db[0].dispose()
    assert submit(db, "quality", [], raw=second).status == "duplicate"
    assert sum(r["quantity"] for r in current(db, "quality")) == 48
    assert sum(r["waste"] for r in current(db, "waste")) == 70
