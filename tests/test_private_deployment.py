"""Independent mocked deployment checks; no real Microsoft credentials or network."""
from copy import deepcopy
import json
from pathlib import Path
import httpx
import pytest
from sqlalchemy import text
from alembic import command as migration
from alembic.config import Config
from backend.db import build_engine
from backend.seed import seed
from backend.microsoft.backfill import run,validate_plan
from backend.microsoft.orchestrator import readers
from backend.microsoft.graph import GraphError
from backend.microsoft.master_plan import render
from backend.microsoft.deployment_check import permissions,smoke,INGEST_READ,INGEST_WRITE,INGEST_UPDATE,READ_ONLY_PATHS
from backend.ingestion.synthetic import waste_workbook
from release.private_bundle import build,verify,REQUIRED

@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'private-rehearsal.db'}"
    monkeypatch.setenv("APP_MODE","synthetic")
    monkeypatch.setenv("DATABASE_URL",url)
    migration.upgrade(Config("alembic.ini"),"head")
    seed(url)
    e=build_engine(url)
    yield e
    e.dispose()

def batch():
    start,end="2021-01-01T00:00:00Z","2021-06-01T00:00:00Z"
    dates=[f"2021-{i:02}-01T00:00:00Z" for i in range(1,7)]
    q=[{"id":str(i+1),"eTag":"1","fields":{"Machine":"DEMO-01","Defect":"D-A","ObservedAt":a,"Count":2}} for i,a in enumerate(dates[:-1])]
    waste=[{"id":"history-w-"+str(i),"equipment":"DEMO-01","start":a,"end":z,"production":100,"waste":4,"reported_rate":4,"tags":{"D-A":4}} for i,(a,z) in enumerate(zip(dates,dates[1:]))]
    states=[{"id":"history-m-"+str(i),"equipment":"DEMO-01","start":a,"end":z,"state":"RUN"} for i,(a,z) in enumerate(zip(dates,dates[1:]))]
    manifests=[{"transport":"list","site_id":"fixture.sharepoint.com,site,web","list_id":"fixture-list","alias":"quality",
        "kind":"quality","start":start,"end":end,"fields":{"equipment":"Machine","defect":"Defect","timestamp":"ObservedAt","quantity":"Count"},"expected_ids":[x["id"] for x in q]}]
    for kind,fmt in (("waste","xlsx"),("states","json")):
        manifests.append({"transport":"file","alias":kind,"drive_id":kind+"-drive","download_hosts":["fixture.sharepoint.com"],
            "items":{kind+"-item":{"kind":kind,"fmt":fmt,"start":start,"end":end}}})
    data={"waste-drive":waste_workbook(waste),"states-drive":json.dumps(states).encode()}
    def handler(req):
        assert req.method=="GET"
        if "/lists/" in req.url.path:
            return httpx.Response(200,json={"value":q})
        drive=req.url.path.split("/")[3]
        item=drive.split("-")[0]+"-item"
        payload=data[drive]
        if req.url.path.endswith("/delta"):
            return httpx.Response(200,json={"value":[{"id":item,"eTag":"1","file":{}}],"@odata.deltaLink":str(req.url)+"?cursor=1"})
        if req.url.path.endswith("/content"):
            return httpx.Response(200,content=payload)
        return httpx.Response(200,json={"id":item,"eTag":"1","size":len(payload),"file":{}})
    client=httpx.Client(transport=httpx.MockTransport(handler))
    selected=readers(client,lambda:"fixture",manifests,wait=lambda _:None)
    plan={"start":start,"end":end,"equipment_ids":["DEMO-01"],"controls":{
        "quality":{selected[0].key:{"DEMO-01":{"records":5,"quantity":10}}},
        "waste":{"waste-item":{"DEMO-01":{"records":5,"production":500,"waste":20}}},
        "states":{"states-item":{"DEMO-01":{"records":5,"duration_seconds":151*86400}}}}}
    return client,manifests,plan

def test_five_month_control_totals_replay_and_mismatch(db):
    client,manifests,plan=batch()
    with client:
        result=run(db,client,lambda:"fixture",manifests,plan,wait=lambda _:None)
        assert result["status"]=="matched_controls",result
        assert result["matched_items"]==3 and result["quality_items_observation_coverage_unverified"]==1
        assert result["business_coverage_approved"] is False and result["scheduled_poll_advanced"] is False
        assert run(db,client,lambda:"fixture",manifests,plan,wait=lambda _:None)["status"]=="matched_controls"
        with db.connect() as conn:
            assert conn.execute(text("SELECT COUNT(*) FROM waste_reports")).scalar_one()==7
            assert conn.execute(text("SELECT COUNT(*) FROM connector_state WHERE last_success IS NOT NULL OR checkpoint IS NOT NULL")).scalar_one()==0
        wrong=deepcopy(plan)
        wrong["controls"]["waste"]["waste-item"]["DEMO-01"]["production"]=501
        result=run(db,client,lambda:"fixture",manifests,wrong,wait=lambda _:None)
        assert result["status"]=="blocked" and result["mismatched_items"]==1
        wrong=deepcopy(plan)
        wrong["end"]="2021-05-01T00:00:00Z"
        with pytest.raises(GraphError,match="five_calendar_months"):
            validate_plan(readers(client,lambda:"fixture",manifests),wrong)

def test_history_manifest_missing_scope_and_gap_before_fetch():
    client,manifests,plan=batch()
    with client:
        wrong=deepcopy(plan)
        wrong["equipment_ids"].append("DEMO-02")
        with pytest.raises(GraphError,match="gap_or_overlap"):
            validate_plan(readers(client,lambda:"fixture",manifests),wrong)
        wrong=deepcopy(plan)
        wrong["controls"].pop("waste")
        with pytest.raises(GraphError,match="missing_history_controls"):
            validate_plan(readers(client,lambda:"fixture",manifests),wrong)

def test_master_plan_insert_only_and_escaped_literals():
    config=json.loads(Path("infra/private-dev.example.json").read_text())
    config["sql"]["database"]="waste_dev_fixture"
    manifest=json.loads(Path("infra/masters.example.json").read_text())
    manifest["equipment"][0]["name"]="Reviewer's equipment"
    sql=render(config,manifest)
    assert "Reviewer's equipment" not in sql and "Reviewer''s equipment" in sql
    assert "DB_NAME()" in sql and "version_num='0008'" in sql
    assert "INSERT dbo.equipment" in sql and "INSERT dbo.defects" in sql and "no overwrite" in sql
    assert "ROLLBACK TRANSACTION" in sql and "UPDATE dbo." not in sql and "DELETE FROM" not in sql
    manifest["equipment"].append(dict(manifest["equipment"][0]))
    with pytest.raises(ValueError,match="duplicate_master"):
        render(config,manifest)

class Scalar:
    def __init__(self,value):
        self.value=value
    def scalar_one(self):
        return self.value

class PermissionConnection:
    def __init__(self,role,extra=None):
        self.role=role
        self.extra=extra
    def execute(self,stmt,params=None):
        sql=str(stmt)
        assert sql.startswith("SELECT")
        if not params:
            return Scalar(0)
        perm=params["permission"]
        if "object" not in params:
            return Scalar(0)
        table=params["object"].split(".")[1]
        allowed=perm=="SELECT" and (self.role=="api" or table in INGEST_READ)
        allowed=allowed or (self.role=="ingest" and ((perm=="INSERT" and table in INGEST_WRITE) or (perm=="UPDATE" and table in INGEST_UPDATE)))
        return Scalar(int(allowed or self.extra==(table,perm)))

def test_effective_permission_gate_read_only_and_ingestion_scope():
    assert permissions(PermissionConnection("api"),"api")
    assert permissions(PermissionConnection("ingest"),"ingest")
    assert not permissions(PermissionConnection("api",("equipment","INSERT")),"api")
    assert not permissions(PermissionConnection("ingest",("procedure_steps","UPDATE")),"ingest")

def test_smoke_checks_private_read_only_contract():
    def handler(req):
        assert req.method=="GET"
        path=req.url.path
        auth=req.headers.get("Authorization")
        if path=="/api/v1/health":
            return httpx.Response(200,json={"mode":"private-dev"})
        if path=="/api/v1/demo-summary":
            return httpx.Response(404)
        if path=="/openapi.json":
            return httpx.Response(200,json={"paths":{p:{"get":{}} for p in READ_ONLY_PATHS}})
        if not auth:
            return httpx.Response(401)
        assert auth=="Bearer fixture"
        if path.endswith("/workspace"):
            return httpx.Response(200,json={"mode":"private-dev","write_enabled":False,"authenticated":True})
        if path.endswith("/me"):
            return httpx.Response(200,json={"equipment_ids":["DEMO-01"]})
        return httpx.Response(200 if req.url.params["equipment_id"]=="DEMO-01" else 403,json={})
    with httpx.Client(base_url="https://api.example.invalid",transport=httpx.MockTransport(handler)) as client:
        assert smoke(client,"fixture","DEMO-01","DEMO-02")["status"]=="passed"

def test_private_bundle_integrity(tmp_path):
    for name in REQUIRED:
        p=tmp_path/name
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text("synthetic")
    build(tmp_path,"a"*40,"sha256:"+"b"*64,"sha256:"+"c"*64)
    assert verify(tmp_path)["deployment_authorized"] is False
    (tmp_path/"api-image.tar.gz").write_text("changed")
    with pytest.raises(ValueError,match="checksum"):
        verify(tmp_path)


def test_poll_is_blocked_during_backfill(monkeypatch):
    from backend.microsoft import activation
    from backend.microsoft.orchestrator import private_poll
    monkeypatch.setattr(activation,"load",lambda role:({},None,None,None,role))
    monkeypatch.setenv("CONNECTOR_MODE","private-dev")
    monkeypatch.setenv("PRIVATE_DEV_BACKFILL_ENABLED","1")
    with pytest.raises(RuntimeError,match="polling disabled"):
        private_poll()
