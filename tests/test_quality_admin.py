from datetime import datetime,timedelta,timezone
from decimal import Decimal
import json
from pathlib import Path
import pytest
from sqlalchemy import text
from alembic import command as migration
from alembic.config import Config
from fastapi.testclient import TestClient
from backend.db import build_engine
from backend.seed import seed
from backend.main import create_app
from backend.intelligence.quality import quality_metrics
from backend.intelligence.admin import draft,publish,listing
from backend.intelligence.common import RuleError
from backend.intelligence.cases import Principal,command,read_case
from backend.intelligence.targets import publish_target,evaluate_window
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import json_bytes,waste_workbook
from backend.agents.service import advance,read

EQ="DEMO-01"
A=datetime(2020,1,1,tzinfo=timezone.utc)
B=A+timedelta(hours=8)
C=A+timedelta(hours=16)
M=Principal("demo-manager","manager",frozenset({EQ}))
OP=Principal("demo-operator","operator",frozenset({EQ}))
R=Principal("demo-reviewer","reviewer",frozenset({EQ}))
HEAD={"Origin":"http://127.0.0.1:8000","X-Demo-Command":"synthetic-only"}

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'qa.db'}"
    monkeypatch.setenv("DATABASE_URL",url)
    monkeypatch.setenv("APP_MODE","synthetic")
    monkeypatch.delenv("DEMO_WRITE_ENABLED",raising=False)
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    e=build_engine(url)
    yield e,url
    e.dispose()

def config(db,kind,payload):
    cid=draft(db[0],M,EQ,kind,payload)
    publish(db[0],M,EQ,cid)
    return cid

def count(db,sql):
    with db[0].connect() as conn:
        return conn.execute(text(sql)).scalar_one()

def test_quality_unknown_and_scheduled_observations(db):
    k=quality_metrics(db[0],EQ,A,B)
    assert k["quality"]["observations"]==2
    assert k["quality"]["defect_quantities"]=={"D-A":12,"D-B":8}
    assert k["quality"]["compliance_percent"] is None
    config(db,"schedule",{"start":A.isoformat(),"end":(A+timedelta(hours=2)).isoformat()})
    config(db,"schedule",{"start":(A+timedelta(hours=2)).isoformat(),"end":B.isoformat()})
    k=quality_metrics(db[0],EQ,A,B)
    assert k["quality"]["compliance_percent"]==Decimal(100)
    assert k["quality"]["observed_slots"]==2
    assert quality_metrics(db[0],EQ,A,C+timedelta(hours=1))["machine"]["mtbf_hours"] is None

def test_mtbf_boundaries_planned_stop_and_zero_failures(db):
    k=quality_metrics(db[0],EQ,A,A+timedelta(hours=9))["machine"]
    assert k["operating_hours"]==7 and k["failure_events"]==2 and k["mtbf_hours"]==Decimal("3.5")
    assert quality_metrics(db[0],EQ,A,A+timedelta(hours=3))["machine"]["mtbf_hours"] is None
    assert quality_metrics(db[0],EQ,A+timedelta(hours=3,minutes=30),A+timedelta(hours=4))["machine"]["failure_events"]==0
    rows=json.loads(Path("fixtures/synthetic/sources.json").read_text())["states"]
    rows[1]["state"]="STOP"
    assert ingest(db[0],kind="states",external_key="synthetic-states",revision="2",expected_previous="1",payload=json_bytes(rows),fmt="json").status=="accepted"
    k=quality_metrics(db[0],EQ,A,A+timedelta(hours=9))["machine"]
    assert k["planned_stop_hours"]==1 and k["failure_events"]==1 and k["mtbf_hours"]==7

def test_config_drafts_publish_roles_mapping_and_target(db):
    with pytest.raises(RuleError,match="forbidden"):
        draft(db[0],OP,EQ,"defect",{"code":"DEMO-C","name":"Demo C"})
    cid=draft(db[0],M,EQ,"defect",{"code":"DEMO-C","name":"Demo C"})
    assert not any(x["id"]=="DEMO-C" for x in listing(db[0],R,EQ)["defects"])
    with pytest.raises(RuleError,match="forbidden"):
        publish(db[0],OP,EQ,cid)
    publish(db[0],M,EQ,cid)
    assert publish(db[0],M,EQ,cid)==cid
    config(db,"mapping",{"source_kind":"quality","category":"defect","external_code":"DEMO-EXT-C","canonical_id":"DEMO-C"})
    rows=json.loads(Path("fixtures/synthetic/sources.json").read_text())["quality"]
    rows[0]["defect"]="DEMO-EXT-C"
    assert ingest(db[0],kind="quality",external_key="synthetic-quality",revision="2",expected_previous="1",payload=json_bytes(rows),fmt="json").status=="accepted"
    assert quality_metrics(db[0],EQ,A,B)["quality"]["defect_quantities"]["DEMO-C"]==12
    config(db,"target",{"metric":"waste_percent","threshold":3,"effective_from":A.isoformat()})
    assert listing(db[0],M,EQ)["targets"][0]["threshold"]==3
    assert count(db,"SELECT COUNT(*) FROM audit_events WHERE event_type='configuration_published'")==3

def start_case(db):
    publish_target(db[0],M,EQ,"waste_percent",3,A)
    cid=evaluate_window(db[0],M,EQ,A,B,as_of=C,max_age=timedelta(days=1))[0]["case_id"]
    command(db[0],M,cid,1,"assign","assign",owner=OP.actor)
    command(db[0],OP,cid,2,"start","start")
    return cid

def test_procedure_version_pinned_and_invalid_graph_rollback(db):
    cid=start_case(db)
    def step(version,op,choice=None):
        return advance(db[0],OP,cid,expected_version=version,expected_case_version=3,command_key=str(version),operation=op,choice=choice)
    step(0,"start")
    selected=step(1,"choose_defect","D-A")
    config(db,"procedure",{"defect_id":"D-A","title":"Synthetic revised","edges":{}})
    assert read(db[0],OP,cid)["procedure_id"]==selected["procedure_id"]
    assert step(2,"answer","yes")["procedure_id"]==selected["procedure_id"]
    bad=draft(db[0],M,EQ,"procedure",{"defect_id":"D-A","title":"Synthetic invalid","edges":{"review_evidence":{"yes":"review_evidence"}}})
    with pytest.raises(RuleError,match="invalid_procedure"):
        publish(db[0],M,EQ,bad)
    assert count(db,"SELECT COUNT(*) FROM procedure_versions")==3

def test_measured_review_failure_then_pass_with_new_report(db):
    cid=start_case(db)
    command(db[0],OP,cid,3,"act","record_action",note="Invented action",effective_at=B)
    command(db[0],OP,cid,4,"submit","submit_review")
    with TestClient(create_app(db[1],"no-ui")) as client:
        detail=client.get("/api/v1/cases/"+cid).json()
        candidate=detail["verification_candidates"][0]
        assert candidate["passed"] is False
    with pytest.raises(RuleError,match="valid_post_action_report"):
        command(db[0],R,cid,5,"fake","approve",note="Fake",evidence_ref="unverified")
    result=command(db[0],R,cid,5,"review","approve",note="Measured",evidence_ref=candidate["report_id"])
    assert result["status"]=="investigating"
    assert command(db[0],R,cid,5,"review","approve",note="Measured",evidence_ref=candidate["report_id"])==result
    # A subsequent action uses a subsequent, non-overlapping report.
    new=[{"id":"w-new","equipment":EQ,"start":C.isoformat(),"end":(C+timedelta(hours=8)).isoformat(),"production":500,"waste":5,"reported_rate":1,"tags":{"D-A":5}}]
    assert ingest(db[0],kind="waste",external_key="synthetic-later",revision="1",payload=waste_workbook(new),fmt="xlsx").status=="accepted"
    command(db[0],OP,cid,6,"act2","record_action",note="Second invented action",effective_at=C)
    command(db[0],OP,cid,7,"submit2","submit_review")
    with TestClient(create_app(db[1],"no-ui")) as client:
        candidate=client.get("/api/v1/cases/"+cid).json()["verification_candidates"][0]
        assert candidate["passed"] is True
    assert command(db[0],R,cid,8,"review2","approve",note="Measured pass",evidence_ref=candidate["report_id"])["status"]=="closed"
    assert read_case(db[0],R,cid)["status"]=="closed"
    assert count(db,"SELECT COUNT(*) FROM action_verifications")==2

def test_admin_api_gate(db,monkeypatch):
    with TestClient(create_app(db[1],"no-ui")) as client:
        body={"equipment_id":EQ,"role":"manager","kind":"defect","payload":{"code":"DEMO-C","name":"Demo C"}}
        url="/api/v1/demo/admin/drafts"
        assert client.post(url,json=body,headers=HEAD).status_code==403
        monkeypatch.setenv("DEMO_WRITE_ENABLED","1")
        assert client.post(url,json=dict(body,role="operator"),headers=HEAD).status_code==403
        d=client.post(url,json=body,headers=HEAD).json()["id"]
        assert client.post(url+"/"+d+"/publish",json={"equipment_id":EQ,"role":"manager"},headers=HEAD).status_code==200
        assert client.get("/api/v1/admin/configuration",params={"equipment_id":EQ}).status_code==200
        assert client.get("/api/v1/quality",params={"equipment_id":EQ,"start":A.isoformat(),"end":B.isoformat()}).status_code==200
