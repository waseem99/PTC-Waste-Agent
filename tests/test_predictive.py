from datetime import datetime,timedelta,timezone
from decimal import Decimal
import pytest
from alembic import command as migration
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from backend.db import build_engine
from backend.seed import seed
from backend.main import create_app
from backend.ingestion.history import seed_history,records,START,END,EQUIPMENT
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import waste_workbook
from backend.intelligence.forecast import forecast,linear,rolling
from backend.intelligence.advanced import analytics,action_outcomes
from backend.intelligence.cases import Principal,command
from backend.intelligence.targets import publish_target,evaluate_window
from backend.intelligence.common import RuleError

EQ="DEMO-01"
A=datetime(2020,1,1,tzinfo=timezone.utc)
B=A+timedelta(hours=8)
C=A+timedelta(hours=16)
M=Principal("demo-manager","manager",frozenset({EQ}))
OP=Principal("demo-operator","operator",frozenset({EQ}))
R=Principal("demo-reviewer","reviewer",frozenset({EQ}))

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'predict.db'}"
    monkeypatch.setenv("DATABASE_URL",url)
    monkeypatch.setenv("APP_MODE","synthetic")
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    e=build_engine(url)
    yield e,url
    e.dispose()

def points(n):
    a=START.replace(tzinfo=None)
    return [dict(starts_at=a+timedelta(days=i),ends_at=a+timedelta(days=i+1),rate=2+i*.1,source_id="fixture") for i in range(n)]

def test_linear_forecast_walk_forward_exact_and_scenario():
    result=forecast(points(100),14,20)
    assert result["status"]=="directional"
    assert result["projection"][0]["no_action"]==12
    assert result["projection"][0]["with_action"]==9.6
    assert result["projection"][13]["no_action"]==13.3
    assert result["backtest"][13]["samples"]==59
    assert result["backtest"][13]["linear_mae_pp"]==0
    assert result["backtest"][13]["rolling_mae_pp"]>0
    assert result["projection"][13]["lower"]==result["projection"][13]["upper"]==13.3
    assert forecast(points(28),1,0)["status"]=="limited_validation"
    assert forecast(points(28),1,0)["projection"][0]["upper"] is None

def test_walk_forward_errors_use_only_prior_data():
    rows=points(29)
    rows[-1]["rate"]=100
    result=forecast(rows,1,10)
    expected=abs(linear([x["rate"] for x in rows[:-1]],1)-100)
    assert result["backtest"][0]["samples"]==1
    assert result["backtest"][0]["linear_mae_pp"]==pytest.approx(expected,abs=1e-6)
    assert result["backtest"][0]["rolling_mae_pp"]==pytest.approx(abs(rolling([x["rate"] for x in rows[:-1]])-100),abs=1e-6)

def test_missing_sparse_and_invalid_parameters():
    assert forecast(points(27),7,20)["projection"]==[]
    rows=points(65)
    rows[-20]["rate"]=None
    assert forecast(rows,7,20)["training_days"]==19
    assert forecast(rows,7,20)["projection"]==[]
    rows=points(65)
    del rows[-10]
    assert forecast(rows,7,20)["training_days"]==9
    with pytest.raises(ValueError):
        forecast(points(50),31,20)
    with pytest.raises(ValueError):
        forecast(points(50),7,float("nan"))

def test_history_five_months_idempotent_and_api(db):
    assert len(records()["waste"])==152
    seed_history(db[1])
    seed_history(db[1])
    result=analytics(db[0],EQUIPMENT,START,END,14,20)
    assert len(result["points"])==152
    assert len(result["monthly"])==5
    assert result["forecast"]["training_days"]==152
    assert result["forecast"]["status"]=="directional"
    assert len(result["forecast"]["projection"])==14
    assert all(x["target"]==4 for x in result["points"])
    assert all(x["machine"]["mtbf_hours"]==22 for x in result["monthly"])
    assert all(x["quality"]["compliance_percent"]==100 for x in result["monthly"])
    assert result["points"][0]["channels"]
    with db[0].connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM source_heads WHERE external_key LIKE 'synthetic-history-%'")).scalar_one()==3
    defect=analytics(db[0],EQUIPMENT,START,END,7,0,"D-A")
    assert defect["metric"]=="defect_tag_percent"
    assert defect["points"][0]["numerator"]==result["points"][0]["tags"]["D-A"]
    assert defect["forecast"]["projection"][0]["no_action"]==defect["forecast"]["projection"][0]["with_action"]
    assert analytics(db[0],EQUIPMENT,START,END+timedelta(days=1),7,20)["forecast"]["projection"]==[]
    with TestClient(create_app(db[1],"no-ui")) as client:
        q={"equipment_id":EQUIPMENT,"start":START.isoformat(),"end":END.isoformat(),"horizon":7}
        response=client.get("/api/v1/analytics",params=q)
        assert response.status_code==200,response.text
        assert response.json()["points"][0]["starts_at"].endswith("Z") or response.json()["points"][0]["starts_at"].endswith("+00:00")
        assert len(response.json()["forecast"]["projection"])==7
        assert client.get("/api/v1/analytics",params=dict(q,horizon=31)).status_code==422

def start_case(db):
    publish_target(db[0],M,EQ,"waste_percent",3,A)
    cid=evaluate_window(db[0],M,EQ,A,B,as_of=C,max_age=timedelta(days=1))[0]["case_id"]
    command(db[0],M,cid,1,"assign","assign",owner=OP.actor)
    command(db[0],OP,cid,2,"start","start")
    return cid

def test_before_after_and_recurrence_with_evidence(db):
    cid=start_case(db)
    evaluate_window(db[0],M,EQ,B,C,as_of=C,max_age=timedelta(days=1))
    command(db[0],OP,cid,3,"act","record_action",note="Invented action",effective_at=B)
    command(db[0],OP,cid,4,"submit","submit_review")
    with TestClient(create_app(db[1],"no-ui")) as client:
        candidate=client.get("/api/v1/cases/"+cid).json()["verification_candidates"][0]
        assert command(db[0],R,cid,5,"review","approve",note="Measured failure",evidence_ref=candidate["report_id"])["status"]=="investigating"
        result=client.get("/api/v1/analytics/action-outcomes",params={"equipment_id":EQ})
        assert result.status_code==200,result.text
        row=result.json()["outcomes"][0]
        assert row["comparable"] and row["post_source_current"] and row["baseline_source_current"]
        assert float(row["baseline_value"])==4 and float(row["value"])==6 and float(row["change_pp"])==2
        assert row["review_id"] and row["baseline_evaluation_id"] and row["baseline_source_ids"]
        assert result.json()["recurrences"][0]["recurrence_of"]==cid

def test_verification_requires_equal_duration_first_report(db):
    cid=start_case(db)
    command(db[0],OP,cid,3,"act","record_action",note="Invented action",effective_at=C)
    command(db[0],OP,cid,4,"submit","submit_review")
    new=[dict(id="short",equipment=EQ,start=C.isoformat(),end=(C+timedelta(hours=4)).isoformat(),production=100,waste=1,reported_rate=1,tags={"D-A":1}),
         dict(id="later",equipment=EQ,start=(C+timedelta(hours=4)).isoformat(),end=(C+timedelta(hours=12)).isoformat(),production=100,waste=1,reported_rate=1,tags={"D-A":1})]
    assert ingest(db[0],kind="waste",external_key="synthetic-new",revision="1",payload=waste_workbook(new),fmt="xlsx").status=="accepted"
    with TestClient(create_app(db[1],"no-ui")) as client:
        detail=client.get("/api/v1/cases/"+cid).json()
        assert detail["verification_candidates"]==[]
    with pytest.raises(RuleError,match="valid_post_action_report"):
        command(db[0],R,cid,5,"review","approve",note="No comparable measurement",evidence_ref="fake")
    assert action_outcomes(db[0],EQ)["outcomes"]==[]

def test_historical_source_supersession_is_visible(db):
    cid=start_case(db)
    command(db[0],OP,cid,3,"act","record_action",note="Invented action",effective_at=B)
    command(db[0],OP,cid,4,"submit","submit_review")
    with TestClient(create_app(db[1],"no-ui")) as client:
        report=client.get("/api/v1/cases/"+cid).json()["verification_candidates"][0]["report_id"]
    command(db[0],R,cid,5,"review","approve",note="Measured failure",evidence_ref=report)
    from pathlib import Path
    import json
    rows=json.loads(Path("fixtures/synthetic/sources.json").read_text())["waste"]
    assert ingest(db[0],kind="waste",external_key="synthetic-waste",revision="2",expected_previous="1",payload=waste_workbook(rows),fmt="xlsx").status=="accepted"
    row=action_outcomes(db[0],EQ)["outcomes"][0]
    assert row["post_source_current"] is False
    assert row["baseline_source_current"] is False
    assert row["change_pp"]==Decimal(2)


def test_review_cannot_close_on_corrected_baseline(db):
    from pathlib import Path
    import json
    cid=start_case(db)
    command(db[0],OP,cid,3,"act","record_action",note="Invented",effective_at=B)
    command(db[0],OP,cid,4,"submit","submit_review")
    with TestClient(create_app(db[1],"no-ui")) as client:
        report=client.get("/api/v1/cases/"+cid).json()["verification_candidates"][0]["report_id"]
        rows=json.loads(Path("fixtures/synthetic/sources.json").read_text())["waste"]
        rows[0]["waste"]=1
        rows[0]["tags"]={"D-A":1}
        assert ingest(db[0],kind="waste",external_key="synthetic-waste",revision="2",expected_previous="1",payload=waste_workbook(rows),fmt="xlsx").status=="accepted"
        assert client.get("/api/v1/cases/"+cid).json()["verification_candidates"]==[]
        with pytest.raises(RuleError,match="valid_post_action_report"):
            command(db[0],R,cid,5,"review","approve",note="Old evidence",evidence_ref=report)


def test_analytics_reflects_once_without_caching_data(db, monkeypatch):
    from backend.intelligence import advanced, quality, targets, kpis
    seed_history(db[1])
    original = advanced.reflected
    calls = []

    def reflect(conn, *names):
        calls.append(names)
        return original(conn, *names)

    def redundant(*args, **kwargs):
        pytest.fail("Analytics should reuse the transaction-local table definitions")

    monkeypatch.setattr(advanced, "reflected", reflect)
    monkeypatch.setattr(quality, "reflected", redundant)
    monkeypatch.setattr(targets, "reflected", redundant)
    monkeypatch.setattr(kpis, "reflected", redundant)
    first = analytics(db[0], EQUIPMENT, START, END, 14, 20)
    assert len(calls) == 1
    assert len(first["points"]) == 152 and len(first["monthly"]) == 5
    second = analytics(db[0], EQUIPMENT, START, END, 14, 0)
    assert len(calls) == 2
    assert second["points"] == first["points"]
    assert second["forecast"]["projection"][0]["with_action"] == second["forecast"]["projection"][0]["no_action"]


def test_extended_history_drift_and_rolling_comparison():
    rows = points(180)
    for i, row in enumerate(rows):
        row["rate"] = 2 if i < 140 else 8
    result = forecast(rows, 7, 10)
    # Independent seven-day moving baseline at every historical prediction origin.
    for h, test in enumerate(result["backtest"], 1):
        errors = []
        for i in range(28, 181 - h):
            estimate = sum(x["rate"] for x in rows[i - 7:i]) / 7
            errors.append(abs(estimate - rows[i + h - 1]["rate"]))
        assert test["samples"] == len(errors)
        assert test["rolling_mae_pp"] == pytest.approx(sum(errors)/len(errors), abs=1e-6)
        assert test["rolling_mae_pp"] < test["linear_mae_pp"]
    assert forecast(list(reversed(rows)), 7, 10) == result
    assert not forecast(rows + [rows[-1]], 7, 10)["projection"]
    for p in result["projection"]:
        assert 0 <= p["lower"] <= p["no_action"] <= p["upper"] <= 100
        assert p["with_action"] == pytest.approx(.9*p["no_action"], abs=1e-6)
