from datetime import datetime,timedelta,timezone
from pathlib import Path
import copy
import json
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from alembic import command as migration
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from backend.db import build_engine
from backend.seed import seed
from backend.main import create_app
from backend.intelligence.cases import Principal,command,manual_case
from backend.intelligence.targets import publish_target,evaluate_window
from backend.agents import imports
from backend.agents.service import read,advance
from backend.intelligence.common import RuleError
from backend.integrations.identity import EntraVerifier,Grant

EQ="DEMO-01"
TENANT="00000000-0000-4000-8000-000000000001"
MANAGER="00000000-0000-4000-8000-000000000002"
OPERATOR="00000000-0000-4000-8000-000000000003"
REVIEWER="00000000-0000-4000-8000-000000000004"
OTHER="00000000-0000-4000-8000-000000000005"
M=Principal(MANAGER,"manager",frozenset({EQ}))
OP=Principal(OPERATOR,"operator",frozenset({EQ}))
R=Principal(REVIEWER,"reviewer",frozenset({EQ}))
A=datetime(2020,1,1,tzinfo=timezone.utc)
B=A+timedelta(hours=8)
C=A+timedelta(hours=16)

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'library.db'}"
    monkeypatch.setenv("DATABASE_URL",url)
    monkeypatch.setenv("APP_MODE","synthetic")
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    engine=build_engine(url)
    yield engine,url
    engine.dispose()

def fixture():
    return json.loads(Path("fixtures/synthetic/procedure-import.json").read_text())

def scalar(db,sql):
    with db[0].connect() as conn:
        return conn.execute(text(sql)).scalar_one()

def create(db,key="case",defect=None):
    if defect:
        publish_target(db[0],M,EQ,"defect_tag_percent",1,A,defect_id=defect)
        cid=evaluate_window(db[0],M,EQ,A,B,as_of=C,max_age=timedelta(days=1))[0]["case_id"]
    else:
        cid=manual_case(db[0],OP,EQ,key,"Synthetic investigation")
    command(db[0],M,cid,1,"assign","assign",owner=OPERATOR)
    command(db[0],OP,cid,2,"start","start")
    return cid

def step(db,cid,version,operation,choice=None):
    return advance(db[0],OP,cid,expected_version=version,expected_case_version=3,command_key="step"+str(version),operation=operation,choice=choice)

def review_publish(db,import_id):
    view=imports.inspect(db[0],R,EQ,import_id)
    ids=[x["id"] for x in view["paths"]]
    assert imports.review(db[0],R,EQ,import_id,"approve",ids,"Reviewed all synthetic paths")=="approved"
    assert imports.publish(db[0],M,EQ,import_id)=="published"
    return view["procedure_id"]

def test_import_review_publish_and_withdrawal(db):
    payload=fixture()
    old_case=create(db,"old")
    step(db,old_case,0,"start")
    pinned=step(db,old_case,1,"choose_defect","D-A")["procedure_id"]
    draft=imports.import_draft(db[0],M,EQ,"draft1",payload)
    assert imports.import_draft(db[0],M,EQ,"draft1",payload)==draft
    with pytest.raises(RuleError,match="idempotency_conflict"):
        imports.import_draft(db[0],M,EQ,"draft1",dict(payload,title="Synthetic another"))
    info=imports.inspect(db[0],R,EQ,draft)
    assert info["status"]=="draft" and len(info["paths"])==5
    assert info["steps"]["review_evidence"]["choices"]["yes"]["next"]=="record_observation"
    with pytest.raises(RuleError,match="independent_approval"):
        imports.publish(db[0],M,EQ,draft)
    with pytest.raises(RuleError,match="all_paths"):
        imports.review(db[0],R,EQ,draft,"approve",[info["paths"][0]["id"]],"Incomplete")
    with pytest.raises(RuleError,match="forbidden"):
        imports.review(db[0],M,EQ,draft,"approve",[],"Not authorized")
    pid=review_publish(db,draft)
    assert pid!=pinned
    assert read(db[0],OP,old_case)["procedure_id"]==pinned
    new_case=create(db,"new")
    step(db,new_case,0,"start")
    assert step(db,new_case,1,"choose_defect","D-A")["procedure_id"]==pid
    assert imports.withdraw(db[0],M,EQ,draft,"Synthetic withdrawal")=="withdrawn"
    state=read(db[0],OP,new_case)
    assert not state["guidance_available"] and state["choices"]==[] and state["recommendation"] is None
    assert step(db,new_case,2,"answer","yes")["state"]=="needs_human"
    later=create(db,"later")
    assert "D-A" not in {x["id"] for x in step(db,later,0,"start")["choices"]}
    assert scalar(db,"SELECT COUNT(*) FROM procedure_imports")==1

def test_invalid_graph_rejection_and_stale_publication(db):
    payload=fixture()
    broken=copy.deepcopy(payload)
    broken["edges"]["review_evidence"]["yes"]="review_evidence"
    with pytest.raises(RuleError,match="invalid_procedure"):
        imports.import_draft(db[0],M,EQ,"cycle",broken)
    assert scalar(db,"SELECT COUNT(*) FROM procedure_versions")==2
    with pytest.raises(RuleError,match="synthetic_import"):
        imports.import_draft(db[0],M,EQ,"real",dict(payload,mode="production"))
    with pytest.raises(RuleError,match="invalid_import_schema"):
        imports.import_draft(db[0],M,EQ,"text",dict(payload,instructions="unapproved"))
    first=imports.import_draft(db[0],M,EQ,"first",payload)
    second=imports.import_draft(db[0],M,EQ,"second",payload)
    first_view=imports.inspect(db[0],R,EQ,first)
    imports.review(db[0],R,EQ,first,"approve",[x["id"] for x in first_view["paths"]],"Review")
    review_publish(db,second)
    with pytest.raises(RuleError,match="stale_procedure"):
        imports.publish(db[0],M,EQ,first)
    rejected=imports.import_draft(db[0],M,EQ,"reject",payload)
    assert imports.review(db[0],R,EQ,rejected,"reject",[],"Not accepted")=="rejected"
    with pytest.raises(RuleError,match="independent_approval"):
        imports.publish(db[0],M,EQ,rejected)
    assert scalar(db,"SELECT COUNT(*) FROM procedure_imports WHERE status='published'")==1

@pytest.fixture
def client(db):
    private=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    grants={MANAGER:Grant("manager",frozenset({EQ})),OPERATOR:Grant("operator",frozenset({EQ})),
        REVIEWER:Grant("reviewer",frozenset({EQ})),OTHER:Grant("operator",frozenset({"OTHER"}))}
    verifier=EntraVerifier(TENANT,"mock-api",["mock-connector"],grants,key_resolver=lambda _:private.public_key())
    def token(oid=OPERATOR,role="operator",**changes):
        now=datetime.now(timezone.utc)
        claims=dict(iss=verifier.issuer,aud="mock-api",tid=TENANT,oid=oid,azp="mock-connector",ver="2.0",scp="Waste.Access",
            roles=["Waste."+role],iat=now,nbf=now-timedelta(seconds=1),exp=now+timedelta(minutes=5))
        claims.update(changes)
        return {"Authorization":"Bearer "+jwt.encode(claims,private,algorithm="RS256",headers={"kid":"mock"})}
    with TestClient(create_app(db[1],"no-ui",verifier=verifier)) as c:
        yield c,token

def test_connector_identity_evidence_confirmation_and_handoff(db,client):
    c,token=client
    cid=create(db,defect="D-A")
    base="/api/v1/secure/copilot/cases/"+cid
    assert c.get(base+"/evidence").status_code==401
    assert c.get(base+"/evidence",headers=token(OTHER)).status_code==403
    assert c.get(base+"/evidence",headers=token(azp="wrong-client")).status_code==401
    ev=c.get(base+"/evidence",headers=token()).json()
    assert ev["evaluation_status"]=="breach" and ev["source_ids"] and ev["report_ids"]
    assert ev["numerator"]==30 and ev["denominator"]==1000
    initial=c.get(base+"/guidance",headers=token()).json()
    assert initial["version"]==0 and initial["case_version"]==3
    body=dict(expected_version=0,expected_case_version=3,command_key="start",operation="start",confirmed=False)
    assert c.post(base+"/guidance",json=body,headers=token()).status_code==422
    body["confirmed"]=True
    assert c.post(base+"/guidance",json=dict(body,role="manager"),headers=token()).status_code==422
    assert c.post(base+"/guidance",json=body,headers=token(REVIEWER,"reviewer")).status_code==403
    assert c.post(base+"/guidance",json=body,headers=token(OTHER)).status_code==403
    started=c.post(base+"/guidance",json=body,headers=token()).json()
    assert started["state"]=="question" and started["procedure_id"] and started["current_prompt"]
    assert "messages" not in started
    assert c.post(base+"/guidance",json=body,headers=token()).json()==started
    unknown=dict(body,expected_version=1,command_key="ask",operation="ask",observation="Untrusted synthetic question")
    state=c.post(base+"/guidance",json=unknown,headers=token()).json()
    assert state["state"]=="needs_human" and "Untrusted" not in json.dumps(state)
    escalate=dict(body,expected_version=2,command_key="escalate",operation="escalate",observation="Human help required")
    state=c.post(base+"/guidance",json=escalate,headers=token()).json()
    assert state["case_status"]=="escalated" and state["case_version"]==4
    assert scalar(db,"SELECT COUNT(*) FROM agent_sessions")==1
    assert scalar(db,"SELECT COUNT(*) FROM corrective_actions")==0

def test_authenticated_import_review_and_contract(db,client):
    c,token=client
    base="/api/v1/secure/library/"+EQ+"/imports"
    body={"command_key":"import","payload":fixture()}
    assert c.post(base,json=body,headers=token()).status_code==403
    manager=token(MANAGER,"manager")
    reviewer=token(REVIEWER,"reviewer")
    imp=c.post(base,json=body,headers=manager).json()["id"]
    assert c.get(base+"/"+imp,headers=token()).status_code==403
    view=c.get(base+"/"+imp,headers=reviewer).json()
    review={"decision":"approve","path_ids":[x["id"] for x in view["paths"]],"note":"Reviewed all synthetic paths"}
    assert c.post(base+"/"+imp+"/publish",headers=manager).status_code==422
    assert c.post(base+"/"+imp+"/review",json=review,headers=manager).status_code==403
    assert c.post(base+"/"+imp+"/review",json=review,headers=reviewer).json()["status"]=="approved"
    assert c.post(base+"/"+imp+"/publish",headers=manager).json()["status"]=="published"
    swagger=json.loads(Path("copilot/connector.swagger.json").read_text())
    plan=json.loads(Path("copilot/topic-plan.json").read_text())
    assert swagger["swagger"]=="2.0" and swagger["host"]=="connector.invalid"
    openapi=c.get("/openapi.json").json()
    ids=set()
    for path,methods in swagger["paths"].items():
        for method,op in methods.items():
            actual=openapi["paths"][swagger["basePath"]+path][method]
            assert actual["operationId"]==op["operationId"]
            ids.add(op["operationId"])
    assert ids=={"ReadWasteEvidence","ReadTechnicalGuidance","AdvanceTechnicalGuidance"}
    assert {t["tool"] for t in plan["topics"]}==ids
    assert set(swagger["definitions"]["ConnectorCommand"]["properties"])==set(openapi["components"]["schemas"]["ConnectorCommand"]["properties"])
    assert swagger["security"] and plan["authentication"]=="end-user-delegated"
