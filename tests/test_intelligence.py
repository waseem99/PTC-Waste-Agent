from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import pytest
from alembic import command as migration
from alembic.config import Config
from sqlalchemy import text
from backend.db import build_engine
from backend.seed import seed
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import waste_workbook
from backend.intelligence.common import RuleError
from backend.intelligence.kpis import waste_kpis
from backend.intelligence.cases import Principal, manual_case, read_case, command
from backend.intelligence.targets import publish_target, evaluate_window, scan_report_windows

EQ = "DEMO-01"
A = datetime(2020,1,1,tzinfo=timezone.utc)
B = A + timedelta(hours=8)
C = A + timedelta(hours=16)
AGE = timedelta(hours=24)
MAN = Principal("manager","manager",frozenset({EQ}))
OP = Principal("operator","operator",frozenset({EQ}))
REVIEW = Principal("reviewer","reviewer",frozenset({EQ}))
SYS = Principal("system","system",frozenset({EQ}))

@pytest.fixture
def db(tmp_path,monkeypatch):
    url = f"sqlite:///{tmp_path/'test.db'}"
    monkeypatch.setenv("DATABASE_URL",url)
    monkeypatch.setenv("APP_MODE","synthetic")
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    engine = build_engine(url)
    yield engine
    engine.dispose()

@pytest.fixture
def rows():
    return json.loads(Path("fixtures/synthetic/sources.json").read_text())["waste"]

def scalar(db,sql,params=None):
    with db.connect() as conn:
        return conn.execute(text(sql),params or {}).scalar_one()

def replace(db,rows,revision="2",previous="1",tags=True):
    return ingest(db,kind="waste",external_key="synthetic-waste",revision=revision,expected_previous=previous,
        payload=waste_workbook(rows,include_tags=tags),fmt="xlsx")

def target(db,limit=3,metric="waste_percent",defect=None,start=A,end=None):
    return publish_target(db,MAN,EQ,metric,limit,start,end,defect)

def evaluate(db,start=A,end=B,clock=C,age=AGE):
    return evaluate_window(db,SYS,EQ,start,end,as_of=clock,max_age=age)

def test_weighted_kpi_and_pareto(db):
    k = waste_kpis(db,EQ,A,C)
    assert k["complete"] and k["production"] == 1500 and k["waste"] == 70
    assert k["waste_percent"] == Decimal("4.666667")
    assert [x["quantity"] for x in k["pareto"]] == [50,20]
    assert k["pareto"][0]["share_of_tag_counts"] == Decimal("71.428571")
    assert k["pareto"][-1]["cumulative_share"] == Decimal("100.000000")
    assert k["reports"][0]["reported_rate"] == Decimal("4.000000")

def test_partial_or_missing_window_not_prorated(db):
    k = waste_kpis(db,EQ,A+timedelta(hours=1),C)
    assert not k["complete"] and k["waste_percent"] is None and k["pareto"] is None
    k = waste_kpis(db,EQ,C,C+AGE)
    assert k["production"] is None and k["waste"] is None and k["waste_percent"] is None

def test_revisions_and_overlapping_tags(db,rows):
    rows[0]["tags"]["D-A"] = 70
    rows[0]["reported_rate"] = 7
    assert replace(db,rows).status == "accepted"
    k = waste_kpis(db,EQ,A,C)
    assert k["production"] == 1500 and k["waste"] == 70
    assert k["pareto"][0]["quantity"] == 90
    assert k["pareto"][-1]["cumulative_share"] == Decimal(100)
    assert {"tag_total_difference","reported_rate_difference"} <= set(k["warnings"])
    assert k["reports"][0]["tag_minus_waste"] == 40
    assert scalar(db,"SELECT COUNT(*) FROM waste_reports") == 4

def test_no_tags_or_zero_denominator(db,rows):
    rows[0]["production"] = rows[0]["waste"] = 0
    assert replace(db,rows,tags=False).status == "accepted"
    k = waste_kpis(db,EQ,A,B)
    assert k["waste_percent"] is None and k["pareto"] is None
    target(db)
    r = evaluate(db)[0]
    assert r["status"] == "suppressed" and r["reason"] == "invalid_denominator_or_counts"
    assert scalar(db,"SELECT COUNT(*) FROM cases") == 0

def test_invalid_waste_count_range(db,rows):
    rows[0]["waste"] = 1001
    assert replace(db,rows).status == "accepted"
    assert waste_kpis(db,EQ,A,C)["waste_percent"] is None
    target(db)
    assert evaluate(db)[0]["reason"] == "invalid_denominator_or_counts"

def test_targets_version_and_window_boundary(db):
    first = target(db,3)
    second = target(db,5,start=B)
    assert first != second
    assert evaluate(db,A,B)[0]["target_id"] == first
    assert evaluate(db,B,C)[0]["target_id"] == second
    assert evaluate(db,A,C) == []
    with pytest.raises(RuleError,match="advance"):
        target(db,4,start=A)
    assert scalar(db,"SELECT COUNT(*) FROM target_versions") == 2
    with pytest.raises(RuleError,match="invalid_threshold"):
        target(db,101,start=C)
    with pytest.raises(RuleError,match="forbidden"):
        publish_target(db,OP,EQ,"waste_percent",2,C)

def test_exact_threshold_and_defect_target(db):
    target(db,4)
    target(db,2,"defect_tag_percent","D-A")
    results = evaluate(db)
    by_target = {r["target_id"]:r for r in results}
    assert sorted(r["status"] for r in by_target.values()) == ["breach","within_target"]
    assert scalar(db,"SELECT COUNT(*) FROM cases") == 1

def test_defect_absent_is_unknown(db,rows):
    del rows[0]["tags"]["D-A"]
    assert replace(db,rows).status == "accepted"
    target(db,2,"defect_tag_percent","D-A")
    r = evaluate(db)[0]
    assert r["status"] == "suppressed" and r["reason"] == "missing_defect_counts"

@pytest.mark.parametrize("start,end,clock,age,reason",[
    (A,B,A,AGE,"window_not_ended"),
    (A,B,C+AGE,AGE,"stale_window"),
    (A+timedelta(hours=1),B,C,AGE,"incomplete_window"),
])
def test_suppression(db,start,end,clock,age,reason):
    target(db)
    result = evaluate(db,start,end,clock,age)[0]
    assert result["status"] == "suppressed" and result["reason"] == reason
    assert scalar(db,"SELECT COUNT(*) FROM cases") == 0

def test_latest_rejected_source_suppresses_alerts(db,rows):
    rows[0]["production"] = -1
    assert replace(db,rows).status == "rejected"
    target(db)
    assert evaluate(db)[0]["reason"] == "latest_source_rejected"

def test_case_deduplication_correction_and_recurrence(db,rows):
    target(db,3)
    first = evaluate(db)[0]
    assert first["status"] == "breach"
    assert first["severity"] == "warning"
    case_id = first["case_id"]
    assert evaluate(db)[0]["id"] == first["id"]
    assert scalar(db,"SELECT COUNT(*) FROM cases") == 1
    rows[0]["waste"] = 20
    assert replace(db,rows).status == "accepted"
    corrected = evaluate(db)[0]
    assert corrected["status"] == "within_target" and corrected["case_id"] == case_id
    assert read_case(db,OP,case_id)["status"] == "open"
    assert scalar(db,"SELECT COUNT(*) FROM case_evidence") == 2
    later = evaluate(db,B,C)[0]
    assert read_case(db,OP,later["case_id"])["recurrence_of"] == case_id
    assert scalar(db,"SELECT COUNT(*) FROM cases") == 2

def test_scan_and_concurrent_evaluation(db):
    target(db,1)
    with ThreadPoolExecutor(max_workers=2) as pool:
        r = list(pool.map(lambda _: evaluate(db)[0], range(2)))
    assert r[0]["case_id"] == r[1]["case_id"]
    assert r[0]["id"] == r[1]["id"]
    assert len(scan_report_windows(db,SYS,EQ,as_of=C,max_age=AGE)) == 2
    assert scalar(db,"SELECT COUNT(*) FROM cases") == 2

def test_manual_case_command_lifecycle_and_resume(db):
    case = manual_case(db,OP,EQ,"manual-1","Synthetic investigation")
    assert manual_case(db,OP,EQ,"manual-1","Synthetic investigation") == case
    with pytest.raises(RuleError,match="idempotency"):
        manual_case(db,OP,EQ,"manual-1","Different")
    assigned = command(db,MAN,case,1,"c1","assign",owner=OP.actor)
    assert assigned["row_version"] == 2
    assert command(db,MAN,case,1,"c1","assign",owner=OP.actor) == assigned
    with pytest.raises(RuleError,match="idempotency"):
        command(db,MAN,case,1,"c1","assign",owner="other")
    with pytest.raises(RuleError,match="version"):
        command(db,OP,case,1,"c2","start")
    command(db,OP,case,2,"c2","start")
    command(db,OP,case,3,"c3","escalate",note="Demo assistance required")
    command(db,MAN,case,4,"c4","resume",note="Resume demo")
    command(db,OP,case,5,"c5","record_action",note="Synthetic observation")
    command(db,OP,case,6,"c6","submit_review")
    with pytest.raises(RuleError,match="independent"):
        command(db,Principal("operator","reviewer",frozenset({EQ})),case,7,"c7","approve",note="demo",evidence_ref="ref")
    command(db,REVIEW,case,7,"c7","reject",note="Synthetic verification failed",evidence_ref="demo-ref")
    assert read_case(db,OP,case)["status"] == "investigating"
    command(db,OP,case,8,"c8","record_action",note="Synthetic second observation")
    command(db,OP,case,9,"c9","submit_review")
    final = command(db,REVIEW,case,10,"c10","approve",note="Synthetic review accepted",evidence_ref="demo-ref-2")
    assert final["status"] == "closed"
    assert read_case(db,OP,case)["row_version"] == 11
    assert scalar(db,"SELECT COUNT(*) FROM case_reviews") == 2
    assert scalar(db,"SELECT COUNT(*) FROM corrective_actions") == 2
    assert scalar(db,"SELECT COUNT(*) FROM audit_events WHERE case_id=:c",{"c":case}) == 11
    with pytest.raises(RuleError,match="invalid_transition"):
        command(db,OP,case,11,"c11","start")

def test_permissions_invalid_transition_and_guard(db,monkeypatch):
    case = manual_case(db,OP,EQ,"1","Demo")
    with pytest.raises(RuleError,match="forbidden"):
        read_case(db,Principal("x","operator",frozenset()),case)
    with pytest.raises(RuleError,match="forbidden"):
        command(db,OP,case,1,"a","assign",owner="x")
    with pytest.raises(RuleError,match="invalid_transition"):
        command(db,REVIEW,case,1,"b","approve",note="x",evidence_ref="x")
    assert read_case(db,OP,case)["row_version"] == 1
    monkeypatch.setenv("APP_MODE","live")
    with pytest.raises(RuntimeError,match="synthetic"):
        waste_kpis(db,EQ,A,B)
    with pytest.raises(RuntimeError,match="synthetic"):
        target(db)
