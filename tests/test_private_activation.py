"""Private-dev gates tested with invented configuration and injected transport only."""
import json
from pathlib import Path
from hashlib import sha256
from unittest.mock import MagicMock
import httpx
import pytest
from sqlalchemy import text
from alembic import command as migration
from alembic.config import Config
from fastapi.testclient import TestClient
from backend.db import build_engine
from backend.seed import seed
from backend.microsoft.activation import load,engine,check_engine,identity_matches
from backend.microsoft.orchestrator import readers,poll_sources
from backend.microsoft.graph import GraphError
from backend.intelligence.common import guard_write
from backend.microsoft.identity import EntraVerifier,Grant
from backend.microsoft.sandbox import router
from fastapi import FastAPI

@pytest.fixture
def private(tmp_path,monkeypatch):
    data=json.loads(Path("infra/private-dev.example.json").read_text())
    data["sql"]["database"]="waste_dev_fixture"
    path=tmp_path/"approved.json"
    path.write_text(json.dumps(data))
    for k in ("DATABASE_URL","GITHUB_ACTIONS","SQL_COMPAT_TEST","DEMO_WRITE_ENABLED","DEMO_HISTORY_ENABLED"):
        monkeypatch.delenv(k,raising=False)
    for k,v in {"APP_MODE":"private-dev","PRIVATE_DEV_ROLE":"api","AUTH_MODE":"verified",
        "PRIVATE_DEV_CONFIG":str(path),"PRIVATE_DEV_CONFIG_SHA256":sha256(path.read_bytes()).hexdigest(),
        "PRIVATE_DEV_APPROVAL_REF":data["approval_ref"]}.items():
        monkeypatch.setenv(k,v)
    return data,path

def test_private_activation_rejects_unauthorized_or_modified_config(private,monkeypatch):
    data,path=private
    assert load("api")[1].database=="waste_dev_fixture"
    with pytest.raises(RuntimeError):
        load("ingest")
    with monkeypatch.context() as m:
        m.setenv("GITHUB_ACTIONS","true")
        with pytest.raises(RuntimeError):
            load()
    with monkeypatch.context() as m:
        m.setenv("DATABASE_URL","sqlite:///demo.db")
        with pytest.raises(RuntimeError):
            load()
    with monkeypatch.context() as m:
        m.setenv("AUTH_MODE","demo")
        with pytest.raises(RuntimeError):
            load()
    path.write_text(json.dumps(dict(data,approval_ref="modified")))
    with pytest.raises(RuntimeError):
        load()

def fake_engine():
    obj=MagicMock()
    conn=obj.connect.return_value.__enter__.return_value
    conn.execute.return_value.mappings.return_value.one.return_value={"edition":5,"collation":"Latin1_General_100_BIN2_UTF8"}
    conn.execute.return_value.scalars.return_value.all.return_value=["0008"]
    obj.dialect.name="mssql"
    obj.url=load()[1]
    return obj,conn

def test_private_sql_engine_roles_schema_and_no_ddl(private,monkeypatch):
    obj,conn=fake_engine()
    factory=MagicMock(return_value=obj)
    assert engine("api",factory=factory) is obj
    check_engine(obj)
    assert all(str(c.args[0]).startswith("SELECT") for c in conn.execute.call_args_list)
    assert factory.call_args.kwargs["hide_parameters"] is True
    for purpose in ("domain","ingestion"):
        with pytest.raises(RuntimeError,match="writes disabled"):
            guard_write(obj,purpose)
    monkeypatch.setenv("PRIVATE_DEV_ROLE","ingest")
    with pytest.raises(RuntimeError,match="Unapproved"):
        check_engine(obj)
    engine("ingest",factory=factory)
    guard_write(obj,"ingestion")
    with pytest.raises(RuntimeError,match="writes disabled"):
        guard_write(obj)
    conn.execute.return_value.scalars.return_value.all.return_value=["0006"]
    with pytest.raises(RuntimeError,match="not reviewed"):
        engine("ingest",factory=factory)
    assert obj.dispose.called

def test_private_identity_is_bound_to_exact_approved_clients(private):
    data,_=private
    ids=data["entra"]
    verifier=EntraVerifier(ids["tenant"],ids["api"],[ids["spa"],ids["connector"]],{})
    identity_matches(verifier,{"client_id":ids["spa"]})
    verifier=EntraVerifier(ids["tenant"],ids["api"],[ids["spa"]],{})
    with pytest.raises(RuntimeError,match="mismatch"):
        identity_matches(verifier,{"client_id":ids["spa"]})

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'activation.db'}"
    monkeypatch.setenv("APP_MODE","synthetic")
    monkeypatch.setenv("DATABASE_URL",url)
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    e=build_engine(url)
    yield e
    e.dispose()

def test_private_router_only_verified_reads(db):
    verifier=EntraVerifier("00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000002",
        ["00000000-0000-0000-0000-000000000003"],{"00000000-0000-0000-0000-000000000004":Grant("manager",frozenset({"DEMO-01"}))})
    api=router(db,verifier,private_dev=True)
    assert all(route.methods=={"GET"} for route in api.routes)
    assert all(not route.path.endswith(("/guidance","/agent")) for route in api.routes)
    app=FastAPI()
    app.include_router(api)
    with TestClient(app) as client:
        assert client.get("/api/v1/verified/kpis").status_code in {401,422}
        assert client.post("/api/v1/verified/cases",json={}).status_code in {404,405}
        assert client.get("/api/v1/demo-summary").status_code==404

def manifests():
    root=Path("fixtures/synthetic/connector")
    return [json.loads((root/(n+"-manifest.example.json")).read_text()) for n in ("file","list")]

def test_multi_source_poll_partial_failure_recovery_and_replay(db):
    batch=manifests()
    from backend.ingestion.synthetic import waste_workbook
    payload=waste_workbook([{"id":"test","equipment":"DEMO-01","start":"2020-02-01T00:00:00Z","end":"2020-02-01T08:00:00Z","production":100,"waste":4,"reported_rate":4,"tags":{"D-A":4}}])
    fail_list=True
    def handler(req):
        assert req.method=="GET"
        if "/lists/" in req.url.path:
            if fail_list:
                return httpx.Response(503)
            return httpx.Response(200,json={"value":[{"id":i,"eTag":"1","fields":{"Machine":"DEMO-01","Defect":"D-A","ObservedAt":"2020-02-01T00:00:00Z","Count":2}} for i in ("1","2")]})
        if req.url.path.endswith("/delta"):
            if req.url.params.get("cursor"):
                return httpx.Response(200,json={"value":[],"@odata.deltaLink":str(req.url)})
            return httpx.Response(200,json={"value":[{"id":"file-one","eTag":"1","file":{}}],"@odata.deltaLink":str(req.url)+"?cursor=1"})
        if req.url.path.endswith("/content"):
            return httpx.Response(200,content=payload)
        return httpx.Response(200,json={"id":"file-one","eTag":"1","size":len(payload),"file":{}})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        first=poll_sources(db,client,lambda:"invented",batch,wait=lambda _:None)
        assert first["status"]=="failed" and first["failed"]==1
        fail_list=False
        second=poll_sources(db,client,lambda:"invented",batch,wait=lambda _:None)
        assert second["status"]=="success"
        assert poll_sources(db,client,lambda:"invented",batch,wait=lambda _:None)["status"]=="success"
        with db.connect() as conn:
            assert conn.execute(text("SELECT COUNT(*) FROM waste_reports")).scalar_one()==3
            assert conn.execute(text("SELECT COUNT(*) FROM quality_observations")).scalar_one()==4
        with pytest.raises(GraphError,match="duplicate_source_alias"):
            readers(client,lambda:"invented",[batch[0],batch[0]])
        duplicate=dict(batch[1],alias="other",start="2020-01-31T00:00:00Z")
        with pytest.raises(GraphError,match="duplicate_list_item"):
            readers(client,lambda:"invented",[batch[1],duplicate])


def test_private_connector_has_no_mutation_or_guidance(private):
    from backend.microsoft.preflight import connector
    data,_=private
    doc=connector(data,"copilot/connector.swagger.json",read_only=True)
    assert set(doc["paths"])=={"/kpis","/copilot/cases","/copilot/native-evidence"}
    assert all(set(ops)=={"get"} for ops in doc["paths"].values())


def test_mock_poll_cannot_use_private_database(private,monkeypatch):
    from functions.function_app import run_poll
    monkeypatch.setenv("CONNECTOR_MODE","mock")
    with pytest.raises(RuntimeError,match="restricted to synthetic"):
        run_poll()
