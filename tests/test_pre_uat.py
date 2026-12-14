"""Independent worked-example reconciliation; all records invented."""
from datetime import datetime,timedelta,timezone
from decimal import Decimal
from fractions import Fraction
from concurrent.futures import ThreadPoolExecutor
import pytest
from alembic import command as migration
from alembic.config import Config
from sqlalchemy import text
from fastapi.testclient import TestClient
from backend.db import build_engine
from backend.seed import seed
from backend.main import create_app
from backend.intelligence.kpis import waste_kpis
from backend.intelligence.quality import quality_metrics
from backend.intelligence.targets import evaluate_window,publish_target
from backend.intelligence.cases import Principal
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import waste_workbook

A=datetime(2020,1,1,tzinfo=timezone.utc)
B=A+timedelta(hours=8)
C=A+timedelta(hours=16)
EQ="DEMO-01"
M=Principal("demo-manager","manager",frozenset({EQ}))

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'uat.db'}"
    monkeypatch.setenv("APP_MODE","synthetic")
    monkeypatch.setenv("DATABASE_URL",url)
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    e=build_engine(url)
    yield e,url
    e.dispose()

def round6(x):
    return (Decimal(x.numerator)/Decimal(x.denominator)).quantize(Decimal("0.000001"))

def test_independent_weighted_reconciliation(db):
    result=waste_kpis(db[0],EQ,A,C)
    assert result["production"]==1000+500 and result["waste"]==40+30
    assert result["waste_percent"]==round6(Fraction(70*100,1500))
    assert result["waste_percent"]!=Decimal(5)
    assert result["pareto"][0]["quantity"]==50
    assert result["pareto"][0]["share_of_tag_counts"]==round6(Fraction(50*100,70))
    assert result["pareto"][-1]["cumulative_share"]==100
    q=quality_metrics(db[0],EQ,A,A+timedelta(hours=9))
    assert q["quality"]["defect_quantities"]=={"D-A":12,"D-B":8}
    assert q["quality"]["compliance_percent"] is None
    assert q["machine"]["operating_hours"]==7
    assert q["machine"]["failure_events"]==2
    assert q["machine"]["mtbf_hours"]==Decimal("3.5")

def test_partial_boundary_and_zero_unknown(db):
    assert waste_kpis(db[0],EQ,A+timedelta(minutes=1),C)["waste_percent"] is None
    assert waste_kpis(db[0],EQ,C,C+timedelta(hours=8))["waste_percent"] is None
    rows=[dict(id="zero",equipment=EQ,start=C.isoformat(),end=(C+timedelta(hours=8)).isoformat(),production=0,waste=0,reported_rate=0,tags={})]
    assert ingest(db[0],kind="waste",external_key="zero-window",revision="1",payload=waste_workbook(rows),fmt="xlsx").status=="accepted"
    publish_target(db[0],M,EQ,"waste_percent",3,A)
    result=evaluate_window(db[0],M,EQ,C,C+timedelta(hours=8),as_of=C+timedelta(hours=8),max_age=timedelta(days=1))[0]
    assert result["status"]=="suppressed" and result["value"] is None and result["case_id"] is None

def test_concurrent_breach_scan_idempotent(db):
    publish_target(db[0],M,EQ,"waste_percent",3,A)
    def run(_):
        return evaluate_window(db[0],M,EQ,A,B,as_of=C,max_age=timedelta(days=1))[0]["case_id"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        ids=list(pool.map(run,range(8)))
    assert len(set(ids))==1
    with db[0].connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM target_evaluations")).scalar_one()==1
        assert conn.execute(text("SELECT COUNT(*) FROM cases")).scalar_one()==1

def test_no_accidental_demo_mutations_and_unknown_window(db,monkeypatch):
    monkeypatch.delenv("DEMO_WRITE_ENABLED",raising=False)
    with TestClient(create_app(db[1],"no-ui")) as c:
        assert c.post("/api/v1/demo/scan",json={"equipment_id":EQ},headers={"X-Demo-Command":"synthetic-only","Origin":"http://localhost:8000"}).status_code==403
        params={"equipment_id":EQ,"start":C.isoformat(),"end":(C+timedelta(days=1)).isoformat()}
        data=c.get("/api/v1/analytics",params=params).json()
        assert data["forecast"]["projection"]==[]
        assert c.get("/api/v1/kpis",params=dict(params,start="2020-01-01")).status_code==422


def test_security_headers_and_request_body_limit(db):
    with TestClient(create_app(db[1],"no-ui")) as c:
        res=c.get("/api/v1/workspace")
        assert res.headers["cache-control"]=="no-store"
        assert res.headers["x-content-type-options"]=="nosniff"
        assert res.headers["x-frame-options"]=="DENY"
        assert c.post("/api/v1/demo/cases",json={"summary":"x"*70000}).status_code==413
        def chunks():
            yield b"x"*40000
            yield b"x"*40000
        assert c.post("/api/v1/demo/cases",content=chunks()).status_code==413
