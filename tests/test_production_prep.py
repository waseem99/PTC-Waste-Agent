"""Mock-only production integration contracts; never contact Microsoft services."""
import json
from datetime import datetime,timedelta,timezone
from pathlib import Path
from unittest.mock import MagicMock
import httpx
import pytest
from alembic import command as migration
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from backend.db import build_engine
from backend.seed import seed
from backend.microsoft.graph import GraphError
from backend.microsoft.lists import ListReader
from backend.microsoft.pipeline import sync,status,configuration,reconciliation
from backend.microsoft.preflight import validate,sql_probe,connector

A=datetime(2020,2,1,tzinfo=timezone.utc)
B=A+timedelta(hours=8)
SITE="fixture.sharepoint.com,synthetic-site,synthetic-web"
LIST="synthetic-list"
FIELDS={"equipment":"Machine","defect":"Defect","timestamp":"ObservedAt","quantity":"Count"}

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'prep.db'}"
    monkeypatch.setenv("DATABASE_URL",url)
    monkeypatch.setenv("APP_MODE","synthetic")
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    e=build_engine(url)
    yield e
    e.dispose()

def scalar(db,sql):
    with db.connect() as conn:
        return conn.execute(text(sql)).scalar_one()

def row(item,quantity=2,revision="1"):
    return {"id":item,"eTag":revision,"fields":{"Machine":"DEMO-01","Defect":"D-A","ObservedAt":A.isoformat(),"Count":quantity}}

def reader(client,**kwargs):
    config=dict(site_id=SITE,list_id=LIST,alias="fixture-list",kind="quality",start=A.isoformat(),end=B.isoformat(),
        fields=FIELDS,expected_ids=["1","2"],wait=lambda _:None)
    return ListReader(client,lambda:"synthetic-bearer",**dict(config,**kwargs))

def test_list_snapshot_paged_replay_revision_and_missing(db):
    rows=[row("1"),row("2",3)]
    calls=[]
    def handler(req):
        calls.append(req)
        assert req.method=="GET" and req.headers["Authorization"]=="Bearer synthetic-bearer"
        if req.url.params.get("page")=="2":
            return httpx.Response(200,json={"value":rows[1:]})
        assert req.url.params["$expand"]=="fields($select=Count,Defect,Machine,ObservedAt)"
        return httpx.Response(200,json={"value":rows[:1],"@odata.nextLink":str(req.url).split("?")[0]+"?page=2"})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        source=reader(client)
        assert sync(db,source)["accepted"]==1
        assert len(calls)==4
        assert sync(db,source)["duplicates"]==1
        assert scalar(db,"SELECT COUNT(*) FROM quality_observations")==4
        rows[0]=row("1",4,"2")
        assert sync(db,source)["accepted"]==1
        assert scalar(db,"SELECT COUNT(*) FROM quality_observations")==6
        assert reconciliation(db,source,A,B)["items"][0]["record_count"]==2
        rows.pop()
        result=sync(db,source)
        assert result["status"]=="failed" and result["reason"]=="list_manifest_items_missing"
        assert reconciliation(db,source,A,B)["items"][0]["record_count"]==2
        assert status(db)["alert"]

def test_list_change_during_scan_cross_scope_and_unsupported_fields():
    calls=[]
    def handler(req):
        calls.append(req)
        return httpx.Response(200,json={"value":[row("1",len(calls)),row("2")]})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        source=reader(client)
        with pytest.raises(GraphError,match="snapshot_unstable"):
            source.delta()
        with pytest.raises(GraphError,match="untrusted_list_scope"):
            source.check("https://graph.microsoft.com/v1.0/sites/other/lists/other/items")
        with pytest.raises(GraphError,match="untrusted_list_scope"):
            source.check("https://fixture.sharepoint.com/download",False)
        with pytest.raises(GraphError,match="invalid_list_mapping"):
            reader(client,fields=dict(FIELDS,quantity="Count,Secret"))
        with pytest.raises(GraphError,match="invalid_list_manifest"):
            reader(client,expected_ids=["1","1"])

def test_list_untrusted_nextlink():
    def handler(req):
        return httpx.Response(200,json={"value":[row("1")],"@odata.nextLink":"https://unapproved.example/items"})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(GraphError,match="untrusted_list_scope"):
            reader(client).delta()

def test_backfill_does_not_mask_poll_staleness_and_expected_sources(db):
    def handler(req):
        return httpx.Response(200,json={"value":[row("1"),row("2")]})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        source=reader(client)
        assert sync(db,source,backfill=(A,B))["status"]=="success"
        assert status(db,expected_keys=[configuration(source)])["alert"]
        assert sync(db,source)["status"]=="success"
        assert not status(db,expected_keys=[configuration(source)])["alert"]
        assert status(db,expected_keys=[configuration(source),"missing"])["missing_expected_connectors"]==1
        with db.begin() as conn:
            conn.execute(text("UPDATE connector_state SET last_success='2000-01-01'"))
        assert sync(db,source,backfill=(A,B))["status"]=="success"
        assert status(db,stale_after_minutes=5)["alert"]
        with pytest.raises(ValueError):
            status(db,stale_after_minutes=0)

def sample():
    return json.loads(Path("infra/private-dev.example.json").read_text())

def test_private_configuration_and_connector_preparation():
    data=sample()
    url,ids,host=validate(data)
    assert url.password is None and url.query["Encrypt"]=="yes" and url.query["TrustServerCertificate"]=="no"
    assert url.query["Authentication"]=="ActiveDirectoryMsi"
    assert host=="api.example.invalid"
    doc=connector(data,"copilot/connector.swagger.json")
    assert ids["tenant"] in doc["securityDefinitions"]["entra"]["authorizationUrl"]
    assert ids["api"] in next(iter(doc["securityDefinitions"]["entra"]["scopes"]))
    assert "REPLACE-" not in json.dumps(doc)
    assert len(doc["paths"])==4
    with pytest.raises(ValueError):
        validate(dict(data,environment="production"))
    with pytest.raises(ValueError):
        validate(dict(data,api_host="https://bad.example/anything"))
    with pytest.raises(ValueError):
        validate(dict(data,entra=dict(data["entra"],spa=data["entra"]["api"])))

def test_sql_read_only_probe_and_redaction():
    engine=MagicMock()
    conn=engine.connect.return_value.__enter__.return_value
    conn.execute.return_value.mappings.return_value.one.return_value={"collation":"Latin1_General_100_BIN2_UTF8","edition":5,"has_version":1}
    conn.execute.return_value.scalars.return_value.all.return_value=["0008"]
    factory=MagicMock(return_value=engine)
    assert sql_probe(sample(),factory)["status"]=="ready_for_review"
    assert all(str(c.args[0]).startswith("SELECT") for c in conn.execute.call_args_list)
    assert engine.dispose.called
    conn.execute.return_value.scalars.return_value.all.return_value=["0006"]
    assert sql_probe(sample(),factory)["status"]=="blocked"
    factory.side_effect=OperationalError("sensitive URL",{},Exception("sensitive internal value"))
    report=sql_probe(sample(),factory)
    assert report["reason"]=="sql_connection_or_probe_failed"
    assert "sensitive" not in json.dumps(report)


def test_manifest_factory_accepts_only_approved_shapes():
    from backend.microsoft.source_config import reader_from_manifest
    from backend.microsoft.graph import GraphReader
    with httpx.Client(transport=httpx.MockTransport(lambda req:httpx.Response(500))) as client:
        for name,cls in (("list",ListReader),("file",GraphReader)):
            manifest=json.loads(Path("fixtures/synthetic/connector/"+name+"-manifest.example.json").read_text())
            assert isinstance(reader_from_manifest(client,lambda:"mock",manifest),cls)
            with pytest.raises(GraphError,match="invalid_source_manifest"):
                reader_from_manifest(client,lambda:"mock",dict(manifest,unexpected="field"))
