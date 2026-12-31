"""Real SQL Server smoke test; never run against client or Azure databases."""
import os
from datetime import datetime,timedelta,timezone
from decimal import Decimal
import pytest
from alembic import command as migration
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url
from backend.db import build_engine
from backend.intelligence.common import write_tx,reflected
from backend.intelligence.cases import Principal,command,read_case
from backend.intelligence.targets import publish_target,evaluate_window
from backend.intelligence.kpis import waste_kpis
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import waste_workbook
from backend.agents.library import install_demo_library
from backend.agents.service import advance
from backend.microsoft.sql import azure_sql_url

def test_azure_sql_configuration_has_strict_tls():
    url=azure_sql_url("fixture.database.windows.net","synthetic","00000000-0000-0000-0000-000000000001")
    assert url.query["Encrypt"]=="yes" and url.query["TrustServerCertificate"]=="no"
    assert url.query["Authentication"]=="ActiveDirectoryMsi"
    assert url.password is None
    with pytest.raises(ValueError):
        azure_sql_url("not-approved.example","synthetic","00000000-0000-0000-0000-000000000001")

@pytest.mark.skipif(os.getenv("SQL_COMPAT_TEST")!="1",reason="Disposable SQL Server test only")
def test_sql_server_migration_and_domain_workflow():
    url=os.environ["DATABASE_URL"]
    parsed=make_url(url)
    assert parsed.host in {"127.0.0.1","localhost"} and parsed.database=="waste_compat"
    assert os.getenv("APP_MODE")=="synthetic"
    migration.upgrade(Config("alembic.ini"),"head")
    engine=build_engine(url)
    eq="DEMO-01"
    manager=Principal("sql-manager","manager",frozenset({eq}))
    operator=Principal("sql-operator","operator",frozenset({eq}))
    reviewer=Principal("sql-reviewer","reviewer",frozenset({eq}))
    a=datetime(2020,1,1,tzinfo=timezone.utc)
    b=a+timedelta(hours=8)
    c=b+timedelta(hours=8)
    try:
        with write_tx(engine) as conn:
            t=reflected(conn,"equipment","defects")
            conn.execute(t["equipment"].insert().values(id=eq,code=eq,name="Synthetic SQL test"))
            for d in ("D-A","D-B"):
                conn.execute(t["defects"].insert().values(id=d,code=d,name=d))
            install_demo_library(conn)
        rows=[dict(id="sql-1",equipment=eq,start=a.isoformat(),end=b.isoformat(),production=100,waste=5,reported_rate=5,tags={"D-A":5}),
            dict(id="sql-2",equipment=eq,start=b.isoformat(),end=c.isoformat(),production=100,waste=1,reported_rate=1,tags={"D-A":1})]
        payload=waste_workbook(rows)
        kwargs=dict(kind="waste",external_key="sql-fixture",revision="1",payload=payload,fmt="xlsx")
        assert ingest(engine,**kwargs).status=="accepted"
        assert ingest(engine,**kwargs).status=="duplicate"
        assert waste_kpis(engine,eq,a,c)["waste_percent"]==Decimal(3)
        publish_target(engine,manager,eq,"waste_percent",3,a)
        cid=evaluate_window(engine,manager,eq,a,b,as_of=c,max_age=timedelta(days=1))[0]["case_id"]
        command(engine,manager,cid,1,"assign","assign",owner=operator.actor)
        command(engine,operator,cid,2,"start","start")
        view=advance(engine,operator,cid,expected_version=0,expected_case_version=3,command_key="start-agent",operation="start")
        assert view["state"]=="choose_defect"
        command(engine,operator,cid,3,"act","record_action",note="Synthetic observation",effective_at=b)
        command(engine,operator,cid,4,"submit","submit_review")
        from backend.intelligence.verification import evidence_candidates
        with engine.connect() as conn:
            t=reflected(conn,"cases","corrective_actions")
            case=conn.execute(t["cases"].select().where(t["cases"].c.id==cid)).mappings().one()
            action=conn.execute(t["corrective_actions"].select().where(t["corrective_actions"].c.case_id==cid)).mappings().one()
            report=evidence_candidates(conn,case,action)[0]["report_id"]
        assert command(engine,reviewer,cid,5,"review","approve",note="Measured pass",evidence_ref=report)["status"]=="closed"
        assert read_case(engine,reviewer,cid)["status"]=="closed"
        with engine.connect() as conn:
            assert conn.execute(text("SELECT COUNT(*) FROM action_verifications")).scalar_one()==1
    finally:
        engine.dispose()


@pytest.mark.skipif(os.getenv("SQL_COMPAT_TEST")!="1",reason="Disposable SQL Server test only")
def test_sql_server_native_evidence_bridge():
    """Exercise 0008 types, revision insert/replay and scoped reads on disposable SQL Server."""
    import test_native_review as fixture_module
    from backend.ingestion.native_operational import import_review,hash_file
    from backend.intelligence.native_operational import evidence
    url=os.environ["DATABASE_URL"]
    parsed=make_url(url)
    assert parsed.host in {"127.0.0.1","localhost"} and parsed.database=="waste_compat"
    assert os.getenv("APP_MODE")=="synthetic"
    migration.upgrade(Config("alembic.ini"),"head")
    engine=build_engine(url)
    sample=fixture_module.NativeReviewTest()
    sample.setUp()
    eq="DEMO-NATIVE-SQL"
    try:
        sample.run_stage()
        with write_tx(engine) as conn:
            t=reflected(conn,"equipment")["equipment"]
            conn.execute(t.insert().values(id=eq,code=eq,name="Invented native SQL fixture"))
        first=import_review(engine,sample.db,hash_file(sample.db),{"DEMO-01":eq})
        assert first["run"]=={"accepted":3}
        assert first["records"]=={"native_waste_reports":1,"native_waste_tags":1,"native_machine_intervals":2,"native_defect_catalogue":2}
        assert import_review(engine,sample.db,hash_file(sample.db),{"DEMO-01":eq})["run"]=={"replayed":3}
        p=Principal("sql-review","reviewer",frozenset({eq}))
        a=datetime(2025,1,1,7,tzinfo=timezone.utc)
        result=evidence(engine,p,eq,a,a+timedelta(days=1),model=True)
        assert result["days"][0]["waste"]["whole_rate"]=="4.761905"
        assert result["days"][0]["waste"]["partial_rate"]=="7.407407"
        assert result["days"][0]["machine"]["running_seconds"]==32400
        assert result["days"][0]["machine"]["mtbf_hours"] is None
    finally:
        sample.tearDown()
        engine.dispose()


@pytest.mark.skipif(os.getenv("SQL_COMPAT_TEST")!="1",reason="Disposable SQL Server test only")
def test_standalone_worker_claims_and_replay():
    from worker.runner import execute
    from worker.synthetic import fixtures, seed
    assert os.getenv("APP_MODE") == "synthetic"
    engine = build_engine(os.environ["DATABASE_URL"])
    assert engine.dialect.name == "mssql"
    try:
        migration.upgrade(Config("alembic.ini"), "head")
        seed(engine)
        now = datetime.now(timezone.utc)
        readers = fixtures(now)
        for feed in ("quality", "waste"):
            first = execute(engine, readers, feed, now)
            assert first["status"] == "success" and first["machines"] == 4 and first["fresh"]
            assert execute(engine, readers, feed, now)["status"] == "not_due"
    finally:
        engine.dispose()
