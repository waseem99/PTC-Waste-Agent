from datetime import datetime,timedelta,timezone
from pathlib import Path
import pytest
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from fastapi.testclient import TestClient
from backend.db import build_engine
from backend.seed import seed
from backend.main import create_app
from backend.ingestion.synthetic import json_bytes
from backend.integrations.graph import Drive,Graph,GraphError
from backend.integrations.mock import MockTransport,Response,mock_backfill
from backend.integrations.poll import poll,health,recover_interrupted,scope_for
from backend.integrations.identity import EntraVerifier,Grant
from backend.integrations.backup import copy_database

TENANT="00000000-0000-4000-8000-000000000001"
MANAGER="00000000-0000-4000-8000-000000000002"
OPERATOR="00000000-0000-4000-8000-000000000003"
REVIEWER="00000000-0000-4000-8000-000000000004"
OTHER="00000000-0000-4000-8000-000000000005"
CLIENT="mock-client"
AUD="mock-api"

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'integration.db'}"
    monkeypatch.setenv("DATABASE_URL",url)
    monkeypatch.setenv("APP_MODE","synthetic")
    monkeypatch.delenv("SECURED_API_REQUIRED",raising=False)
    command.upgrade(Config("alembic.ini"),"head")
    seed(url)
    engine=build_engine(url)
    yield engine,url,tmp_path
    engine.dispose()

def scalar(db,sql):
    with db[0].connect() as conn:
        return conn.execute(text(sql)).scalar_one()

def test_signed_identity_and_cross_role_scope(db):
    private=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    grants={MANAGER:Grant("manager",frozenset({"DEMO-01"})),OPERATOR:Grant("operator",frozenset({"DEMO-01"})),
        REVIEWER:Grant("reviewer",frozenset({"DEMO-01"})),OTHER:Grant("manager",frozenset({"OTHER"}))}
    verifier=EntraVerifier(TENANT,AUD,[CLIENT],grants,key_resolver=lambda _:private.public_key())
    def token(oid=MANAGER,role="manager",**changes):
        now=datetime.now(timezone.utc)
        claims=dict(iss=verifier.issuer,aud=AUD,tid=TENANT,oid=oid,azp=CLIENT,ver="2.0",scp="Waste.Access",
            roles=["Waste."+role],iat=now,nbf=now-timedelta(seconds=1),exp=now+timedelta(minutes=10))
        claims.update(changes)
        return {"Authorization":"Bearer "+jwt.encode(claims,private,algorithm="RS256",headers={"kid":"mock-rsa"})}
    with TestClient(create_app(db[1],"no-ui",verifier=verifier)) as c:
        base="/api/v1/secure"
        assert c.get(base+"/me").status_code==401
        assert c.get(base+"/me",headers=token()).json()["actor"]==MANAGER
        assert c.get(base+"/me",headers=token(aud="wrong")).status_code==401
        assert c.get(base+"/me",headers=token(iss="https://wrong.invalid")).status_code==401
        assert c.get(base+"/me",headers=token(tid=OTHER)).status_code==401
        assert c.get(base+"/me",headers=token(azp="wrong")).status_code==401
        assert c.get(base+"/me",headers=token(scp="other")).status_code==401
        assert c.get(base+"/me",headers=token(exp=datetime.now(timezone.utc)-timedelta(days=1))).status_code==401
        assert c.get(base+"/me",headers=token(nbf=datetime.now(timezone.utc)+timedelta(days=1))).status_code==401
        assert c.get(base+"/me",headers=token(role="operator")).status_code==403
        bad=jwt.encode({"sub":"test"},"not-a-real-key",algorithm="HS256",headers={"kid":"mock"})
        assert c.get(base+"/me",headers={"Authorization":"Bearer "+bad}).status_code==401
        assert c.get("/api/v1/equipment").status_code==404
        assert c.post("/api/v1/demo/scan",json={}).status_code==404
        assert c.get(base+"/equipment",headers=token(oid=OTHER)).json()==[]
        body={"equipment_id":"DEMO-01","command_key":"manual","summary":"Synthetic case"}
        assert c.post(base+"/cases",json=body,headers=token(oid=OTHER)).status_code==403
        cid=c.post(base+"/cases",json=body,headers=token()).json()["case_id"]
        assert c.get(base+"/cases/"+cid,headers=token(oid=OTHER)).status_code==403
        url=base+"/cases/"+cid+"/commands"
        change={"expected_version":1,"command_key":"assign","operation":"assign","owner":OPERATOR}
        assert c.post(url,json=change,headers=token(oid=OPERATOR,role="operator")).status_code==403
        assert c.post(url,json=dict(change,owner=OTHER),headers=token()).status_code==403
        assert c.post(url,json=change,headers=token()).json()["owner"]==OPERATOR
        assert c.post(url,json={"expected_version":2,"command_key":"start","operation":"start"},headers=token(oid=OPERATOR,role="operator")).json()["status"]=="investigating"
        assert c.post(base+"/cases/"+cid+"/agent/commands",json={"expected_version":0,"expected_case_version":3,"command_key":"guide","operation":"start"},headers=token(oid=REVIEWER,role="reviewer")).status_code==403

def test_secured_mode_fails_closed(db,monkeypatch):
    monkeypatch.setenv("SECURED_API_REQUIRED","1")
    with pytest.raises(RuntimeError,match="Verified identity"):
        create_app(db[1],"no-ui")

def graph_setup():
    drive=Drive("quality","demo-drive","demo-folder",frozenset({"download.invalid"}))
    data=json_bytes([dict(id="graph-observation",equipment="DEMO-01",defect="D-A",timestamp="2020-02-01T01:00:00Z",quantity=4)])
    transport=MockTransport(drive,{"one":(data,"v1","one.json")})
    delays=[]
    return drive,transport,Graph(transport,lambda:"mock-token",sleep=delays.append),delays

def test_delta_pagination_retry_download_scope_and_replay(db):
    drive,transport,g,delays=graph_setup()
    next_url=drive.delta+"?page=2"
    transport.overrides[drive.delta]=[Response(429,headers={"Retry-After":"2"}),Response(data={"value":[],"@odata.nextLink":next_url})]
    transport.overrides[next_url]=[Response(data={"value":[transport.item("one")],"@odata.deltaLink":drive.delta+"?token=demo"})]
    assert poll(db[0],g,drive)["accepted"]==1
    assert delays==[2]
    assert any(url.startswith("https://download.invalid") and not headers for url,headers in transport.calls)
    assert all(headers.get("Authorization")=="Bearer mock-token" for url,headers in transport.calls if url.startswith("https://graph.microsoft.com"))
    assert poll(db[0],g,drive)["duplicates"]==1
    assert scalar(db,"SELECT COUNT(*) FROM quality_observations")==3
    assert health(db[0])[0]["generation"]==2
    assert "cursor" not in health(db[0])[0]

def test_malicious_link_and_bad_download_hold_cursor(db):
    drive,t,g,_=graph_setup()
    t.overrides[drive.delta]=[Response(data={"value":[],"@odata.nextLink":"https://untrusted.invalid/steal"})]
    assert poll(db[0],g,drive)["reason"]=="untrusted_graph_link"
    assert health(db[0])[0]["generation"]==0
    assert all("untrusted.invalid" not in u for u,_ in t.calls)
    t.overrides[drive.item("one")+"/content"]=[Response(302,headers={"Location":"https://untrusted.invalid/file"})]
    assert poll(db[0],g,drive)["reason"]=="untrusted_download_host"
    assert poll(db[0],g,drive)["status"]=="success"
    cursor=drive.delta+"?token=demo"
    t.overrides[cursor]=[Response(data={"value":[{"id":"one","deleted":{}}],"@odata.deltaLink":cursor})]
    assert poll(db[0],g,drive)["reason"]=="known_item_removed_requires_review"
    assert health(db[0])[0]["generation"]==1
    t.overrides[cursor]=[Response(410)]
    assert poll(db[0],g,drive)["reason"]=="delta_reset_requires_review"

def test_failed_file_recovery_and_changed_revision(db):
    drive,t,g,_=graph_setup()
    assert poll(db[0],g,drive)["accepted"]==1
    bad=json_bytes([dict(id="graph-observation",equipment="DEMO-01",defect="D-A",timestamp="2020-02-01T01:00:00Z",quantity=-1)])
    t.files["one"]=(bad,"v2","one.json")
    assert poll(db[0],g,drive)["rejected"]==1
    assert health(db[0])[0]["generation"]==1
    good=json_bytes([dict(id="graph-observation",equipment="DEMO-01",defect="D-A",timestamp="2020-02-01T01:00:00Z",quantity=8)])
    t.files["one"]=(good,"v3","one.json")
    assert poll(db[0],g,drive)["accepted"]==1
    assert health(db[0])[0]["generation"]==2
    with db[0].begin() as conn:
        conn.execute(text("UPDATE connector_checkpoints SET status='running' WHERE scope=:s"),{"s":scope_for(drive)})
    with pytest.raises(GraphError,match="poll_already_running"):
        poll(db[0],g,drive)
    with pytest.raises(GraphError,match="confirmation"):
        recover_interrupted(db[0],drive)
    recover_interrupted(db[0],drive,confirmed_stopped=True)
    assert poll(db[0],g,drive)["duplicates"]==1

def test_five_month_mock_backfill_and_backup(db):
    result=mock_backfill(db[0])
    assert len(result)==3 and all(x["accepted"]==5 and x["status"]=="success" for x in result)
    assert scalar(db,"SELECT COUNT(*) FROM waste_reports WHERE equipment_id='DEMO-03'")==152
    assert scalar(db,"SELECT COUNT(*) FROM quality_observations WHERE equipment_id='DEMO-03'")==152
    assert scalar(db,"SELECT COUNT(*) FROM machine_intervals WHERE equipment_id='DEMO-03'")==608
    second=mock_backfill(db[0])
    assert all(x["duplicates"]==5 and x["status"]=="success" for x in second)
    assert scalar(db,"SELECT COUNT(*) FROM connector_items")==15
    source=Path(db[0].url.database)
    backup=db[2]/"backup.db"
    restore=db[2]/"restored.db"
    copy_database(source,backup)
    copy_database(backup,restore)
    e=build_engine("sqlite:///"+str(restore))
    try:
        with e.connect() as conn:
            assert conn.execute(text("SELECT COUNT(*) FROM connector_items")).scalar_one()==15
            assert conn.execute(text("SELECT COUNT(*) FROM waste_reports WHERE equipment_id='DEMO-03'")).scalar_one()==152
    finally:
        e.dispose()
    with pytest.raises(ValueError):
        copy_database(source,backup)
