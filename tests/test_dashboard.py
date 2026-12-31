import pytest
from fastapi.testclient import TestClient
from alembic import command
from alembic.config import Config
from backend.main import create_app
from backend.seed import seed

A="2020-01-01T00:00:00Z"
B="2020-01-01T16:00:00Z"
Q={"equipment_id":"DEMO-01","start":A,"end":B}
HEAD={"Origin":"http://127.0.0.1:8000","X-Demo-Command":"synthetic-only"}

@pytest.fixture
def client(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'demo.db'}"
    monkeypatch.setenv("DATABASE_URL",url)
    monkeypatch.setenv("APP_MODE","synthetic")
    monkeypatch.delenv("DEMO_WRITE_ENABLED",raising=False)
    command.upgrade(Config("alembic.ini"),"head")
    seed(url)
    with TestClient(create_app(url,"no-ui")) as c:
        yield c

def test_read_contracts(client):
    assert client.get("/api/v1/workspace").json()["write_enabled"] is False
    assert client.get("/api/v1/equipment").json()[0]["last_report"].endswith("Z")
    k=client.get("/api/v1/kpis",params=Q).json()
    assert (k["production"],k["waste"],k["waste_percent"])==(1500,70,"4.666667")
    assert k["mode"]=="synthetic" and k["complete"]
    assert len(client.get("/api/v1/trends",params=Q).json())==2
    assert client.get("/api/v1/pareto",params=Q).json()[0]["quantity"]==50
    assert client.get("/api/v1/data-status",params={"equipment_id":"DEMO-01"}).json()["live"] is False
    assert client.get("/api/v1/cases",params={"equipment_id":"DEMO-01"}).json()["total"]==0
    assert client.get("/api/v1/evaluations",params=Q).json()["total"]==0
    assert "/api/v1/kpis" in client.get("/openapi.json").json()["paths"]

def test_filters_and_errors(client):
    assert client.get("/api/v1/kpis",params=dict(Q,equipment_id="unknown")).status_code==404
    assert client.get("/api/v1/kpis",params=dict(Q,start=B,end=A)).status_code==422
    assert client.get("/api/v1/kpis",params=dict(Q,start="2020-01-01T00:00:00")).status_code==422
    out=client.get("/api/v1/kpis",params=dict(Q,start="2020-01-02T00:00:00Z",end="2020-01-03T00:00:00Z")).json()
    assert out["waste_percent"] is None and not out["complete"]
    assert client.get("/api/v1/cases",params={"equipment_id":"DEMO-01","limit":101}).status_code==422
    assert client.get("/api/v1/cases/unknown").status_code==404

def test_demo_write_gate(client,monkeypatch):
    url="/api/v1/demo/scan"
    body={"equipment_id":"DEMO-01"}
    assert client.post(url,json=body,headers=HEAD).status_code==403
    assert client.get("/api/v1/workspace").json()["demo_write_origins"]==[]
    monkeypatch.setenv("DEMO_WRITE_ENABLED","1")
    origins=client.get("/api/v1/workspace").json()["demo_write_origins"]
    assert set(origins)=={f"http://{host}:{port}" for host in ("localhost","127.0.0.1") for port in (8000,5173)}
    for origin in ("https://example.test","http://localhost:8011","null"):
        denied=client.post(url,json=body,headers=dict(HEAD,Origin=origin))
        assert denied.status_code==403 and denied.json()["detail"]["code"]=="local_origin_required"
    assert client.post(url,json=body).status_code==403
    assert client.post(url,json=body,headers=dict(HEAD,Origin="https://untrusted.example")).status_code==403
    assert client.post(url,json=body,headers=HEAD).json()["breaches"]==2
    assert client.post(url,json=body,headers=HEAD).json()["breaches"]==2
    page=client.get("/api/v1/cases",params={"equipment_id":"DEMO-01","limit":1}).json()
    assert page["total"]==2 and len(page["items"])==1
    case=next(x["id"] for x in client.get("/api/v1/cases",params={"equipment_id":"DEMO-01"}).json()["items"] if x["starts_at"]==A)
    detail=client.get("/api/v1/cases/"+case).json()
    assert detail["evidence"] and detail["evaluations"] and detail["audit"]
    assert client.get("/api/v1/evaluations",params=Q).json()["total"]==2
    url="/api/v1/demo/cases/"+case+"/commands"
    def send(role,version,key,op,**extra):
        return client.post(url,headers=HEAD,json=dict(role=role,expected_version=version,command_key=key,operation=op,**extra))
    assert send("operator",1,"bad","assign",owner="demo-operator").status_code==403
    assert send("manager",1,"a","assign",owner="demo-operator").json()["row_version"]==2
    assert send("operator",1,"b","start").status_code==409
    assert send("operator",2,"b","start").json()["status"]=="investigating"
    assert send("operator",3,"c","record_action",note="Invented action").json()["status"]=="action_recorded"
    assert send("operator",4,"d","submit_review").json()["status"]=="awaiting_verification"
    assert send("operator",5,"e","approve",note="demo",evidence_ref="x").status_code==403
    assert send("reviewer",5,"e","approve",note="demo",evidence_ref="x").status_code==422
    candidate=client.get("/api/v1/cases/"+case).json()["verification_candidates"][0]
    assert candidate["passed"] is False
    assert send("reviewer",5,"e","approve",note="demo",evidence_ref=candidate["report_id"]).json()["status"]=="investigating"
    assert client.get("/api/v1/cases/"+case).json()["verifications"][0]["passed"] is False
    manual={"equipment_id":"DEMO-01","role":"operator","command_key":"manual-one","summary":"Invented investigation"}
    first=client.post("/api/v1/demo/cases",headers=HEAD,json=manual).json()
    assert client.post("/api/v1/demo/cases",headers=HEAD,json=manual).json()==first
