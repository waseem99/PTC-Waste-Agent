"""Native operational bridge and verified read surface, invented data only."""
import json
import shutil
import sqlite3
from datetime import datetime,timezone
import pytest
from alembic import command as migration
from alembic.config import Config
from sqlalchemy import text
from fastapi.testclient import TestClient
from backend.db import build_engine
from backend.intelligence.common import RuleError,digest,write_tx,reflected
from backend.intelligence.cases import Principal
from backend.ingestion.native_operational import hash_file,import_review
from backend.intelligence.native_operational import evidence,bounds
from backend.main import create_app
import test_native_review as fixture_module
from test_microsoft import identity  # noqa: F401

EQ="DEMO-01"
ALIASES={EQ:EQ}
START=datetime(2025,1,1,7,tzinfo=timezone.utc)
END=datetime(2025,1,2,7,tzinfo=timezone.utc)
PARAMS={"equipment_id":EQ,"start":START.isoformat(),"end":END.isoformat()}
EXPECTED={"native_waste_reports":1,"native_waste_tags":1,"native_machine_intervals":2,"native_defect_catalogue":2}


@pytest.fixture
def staged():
    sample=fixture_module.NativeReviewTest()
    sample.setUp()
    sample.run_stage()
    yield sample
    sample.tearDown()


@pytest.fixture
def db(tmp_path,monkeypatch):
    url=f"sqlite:///{tmp_path/'operational.db'}"
    monkeypatch.setenv("APP_MODE","synthetic")
    monkeypatch.setenv("DATABASE_URL",url)
    migration.upgrade(Config("alembic.ini"),"0007")
    engine=build_engine(url)
    with write_tx(engine) as conn:
        table=reflected(conn,"equipment")["equipment"]
        for eq in (EQ,"DEMO-OTHER"):
            conn.execute(table.insert().values(id=eq,code=eq,name="Invented equipment"))
    migration.upgrade(Config("alembic.ini"),"head")
    yield engine,url
    engine.dispose()


def run(db,staged,**kw):
    return import_review(db[0],staged.db,hash_file(staged.db),ALIASES,**kw)


def read(db,**kw):
    return evidence(db[0],Principal("invented","reviewer",frozenset({EQ})),EQ,START,END,**kw)


def scalar(db,sql):
    with db[0].connect() as conn:
        return conn.execute(text(sql)).scalar_one()


def test_native_prior_schema_upgrade_import_replay_and_metrics(db,staged):
    assert scalar(db,"SELECT version_num FROM alembic_version")=="0008"
    first=run(db,staged)
    assert first["run"]=={"accepted":3} and first["records"]==EXPECTED
    assert run(db,staged)["run"]=={"replayed":3}
    assert scalar(db,"SELECT COUNT(*) FROM native_source_versions")==3
    assert scalar(db,"SELECT COUNT(*) FROM waste_reports")==0
    assert scalar(db,"SELECT COUNT(*) FROM quality_observations")==0
    assert bounds(db[0],{EQ})=={EQ:(START.isoformat(),END.isoformat())}
    r=read(db)
    w=r["days"][0]["waste"]
    m=r["days"][0]["machine"]
    assert (w["good_production"],w["whole_waste"],w["partial_waste"],w["whole_denominator"],w["partial_denominator"])==(100,5,8,105,108)
    assert (w["whole_rate"],w["partial_rate"])==("4.761905","7.407407")
    assert w["partial_exceeds_whole"] and m["coverage_complete"] and m["mtbf_hours"] is None
    assert m["shifts"]["1"]["RUN_seconds"]==28800 and m["shifts"]["2"]["RUN_seconds"]==3600
    assert r["range_totals"]["whole_rate"]=="4.761905"
    assert r["quality_events"] is None and r["recommendations"] is None


def test_checksum_mapping_and_scope(db,staged):
    with pytest.raises(RuleError,match="review_checksum_mismatch"):
        import_review(db[0],staged.db,"0"*64,ALIASES)
    with pytest.raises(RuleError,match="mapping_incomplete"):
        import_review(db[0],staged.db,hash_file(staged.db),{})
    with pytest.raises(RuleError,match="master_missing"):
        import_review(db[0],staged.db,hash_file(staged.db),{EQ:"NOT-MASTER"})
    assert scalar(db,"SELECT COUNT(*) FROM native_source_versions")==0
    with pytest.raises(RuleError,match="forbidden"):
        evidence(db[0],Principal("invented","reviewer",frozenset({"DEMO-OTHER"})),EQ,START,END)


def test_replacement_requires_predecessor_and_prior_replay_noop(db,staged,tmp_path):
    run(db,staged)
    old=tmp_path/"old-review.sqlite"
    shutil.copyfile(staged.db,old)
    with sqlite3.connect(staged.db) as conn:
        prior=conn.execute("SELECT revision FROM source_heads WHERE source_key='demo-waste-day'").fetchone()[0]
    with db[0].connect() as conn:
        current=conn.execute(text("SELECT source_id FROM native_source_heads WHERE id=:id"),{"id":digest("demo-waste-day")}).scalar_one()
    staged.waste(waste=10)
    staged.doc["sources"][0]["previous_revision"]=prior
    staged.save()
    staged.run_stage()
    with pytest.raises(RuleError,match="stale_predecessor"):
        run(db,staged)
    assert read(db)["days"][0]["waste"]["whole_waste"]==5
    result=run(db,staged,expected_heads={"demo-waste-day":current})
    assert result["run"]=={"accepted":1,"replayed":2}
    assert read(db)["days"][0]["waste"]["whole_waste"]==10
    assert import_review(db[0],old,hash_file(old),ALIASES)["run"]=={"replayed":3}
    assert read(db)["days"][0]["waste"]["whole_waste"]==10
    assert scalar(db,"SELECT COUNT(*) FROM native_source_versions")==4


def test_tampered_stage_rate_rejected_atomically(db,staged):
    with sqlite3.connect(staged.db) as conn:
        key,body=conn.execute("SELECT record_id,body FROM staging_facts WHERE collection='waste_reports'").fetchone()
        value=json.loads(body)
        value["waste_percent"]="99.000000"
        conn.execute("UPDATE staging_facts SET body=? WHERE record_id=?",(json.dumps(value),key))
    with pytest.raises(RuleError,match="invalid_native_rate"):
        run(db,staged)
    assert scalar(db,"SELECT COUNT(*) FROM native_source_versions")==0
    assert scalar(db,"SELECT COUNT(*) FROM native_defect_catalogue")==0


def test_gap_and_missing_unit_suppressed(db,staged):
    staged.db.unlink()
    staged.states(gap=True)
    staged.doc["sources"][0]["equipment_by_sheet"]["Example"]["unit"]=None
    staged.save()
    staged.run_stage()
    run(db,staged)
    r=read(db)
    assert not r["machine_window_complete"] and r["range_totals"] is None
    assert r["range_totals_reason"]=="production_unit_unconfirmed"
    assert r["days"][0]["machine"]["running_seconds"] is None


def test_verified_api_model_projection_and_legacy_isolation(db,staged,identity):  # noqa: F811
    run(db,staged)
    verifier,token=identity
    with TestClient(create_app(db[1],"no-ui",verifier=verifier)) as c:
        root="/api/v1/verified"
        dashboard=root+"/native/evidence"
        model=root+"/copilot/native-evidence"
        manager={"Authorization":token()}
        assert c.get(dashboard,params=PARAMS).status_code==401
        for endpoint in (dashboard,model):
            assert c.get(endpoint,params=dict(PARAMS,equipment_id="DEMO-OTHER"),headers=manager).status_code==403
            assert c.get(endpoint,params=PARAMS,headers=manager).status_code==200
        eq=c.get(root+"/equipment",headers=manager).json()
        assert len(eq)==1 and eq[0]["native_available"] is True and eq[0]["first_report"]==START.isoformat()
        data=c.get(dashboard,params=PARAMS,headers=manager).json()
        assert data["days"][0]["waste"]["pareto"][0]["label"]=="Example defect"
        dto=c.get(model,params=PARAMS,headers=manager).json()
        assert "Example defect" not in json.dumps(dto)
        assert dto["days"][0]["waste"]["whole_rate"]=="4.761905"
        assert "label" not in dto["days"][0]["waste"]["pareto"][0]
        assert c.get(root+"/kpis",params=PARAMS,headers=manager).json()["detail"]["code"]=="native_evidence_required"
        assert c.get(model,params=dict(PARAMS,end="2025-03-01T07:00:00Z"),headers=manager).status_code==422
        assert c.post(root+"/cases",headers=manager,json={"equipment_id":EQ,"summary":"Invented","command_key":"native"}).status_code==422
        assert c.get("/api/v1/native/evidence",params=PARAMS).status_code==404


def test_migration_downgrade_blocks_populated_native_evidence(db,staged):
    run(db,staged)
    with pytest.raises(RuntimeError,match="Restore a reviewed backup"):
        migration.downgrade(Config("alembic.ini"),"0007")
    assert scalar(db,"SELECT COUNT(*) FROM native_source_versions")==3


def test_empty_native_schema_downgrades_and_reupgrades(db):
    migration.downgrade(Config("alembic.ini"),"0007")
    assert scalar(db,"SELECT version_num FROM alembic_version")=="0007"
    migration.upgrade(Config("alembic.ini"),"head")
    assert scalar(db,"SELECT version_num FROM alembic_version")=="0008"


def test_native_equipment_blocks_legacy_case_admin_and_guidance(db,staged,identity):  # noqa: F811
    """Prior synthetic cases and configuration must not become native evidence."""
    from backend.intelligence.cases import manual_case
    verifier,token=identity
    principal=verifier.authenticate(token())
    case_id=manual_case(db[0],principal,EQ,"prior-native-case","Invented prior case")
    run(db,staged)
    with TestClient(create_app(db[1],"no-ui",verifier=verifier)) as c:
        root="/api/v1/verified"
        h={"Authorization":token()}
        for route,params in [
            ("/cases",{"equipment_id":EQ}),
            ("/copilot/cases",{"equipment_id":EQ}),
            (f"/cases/{case_id}",None),
            (f"/cases/{case_id}/agent",None),
            (f"/copilot/cases/{case_id}/guidance",None),
            ("/admin/configuration",{"equipment_id":EQ}),
            ("/library/imports",{"equipment_id":EQ}),
        ]:
            r=c.get(root+route,params=params,headers=h)
            assert r.status_code==422 and r.json()["detail"]["code"]=="native_evidence_required",route
        r=c.post(root+f"/cases/{case_id}/commands",headers=h,json={"expected_version":1,"command_key":"mutate-old-case","operation":"assign"})
        assert r.status_code==422 and r.json()["detail"]["code"]=="native_evidence_required"
        r=c.post(root+"/admin/drafts",headers=h,json={"equipment_id":EQ,"kind":"target","payload":{}})
        assert r.status_code==422 and r.json()["detail"]["code"]=="native_evidence_required"
        assert scalar(db,"SELECT COUNT(*) FROM cases")==1
