"""Synthetic four-equipment review profile, workbook intake and cadence contract."""
from copy import deepcopy
from datetime import datetime, timedelta
from hashlib import sha256
from pathlib import Path
import json

import pytest
from alembic import command as migration
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import text

from backend.db import build_engine
from backend.ingestion.action_review import CAT_FIELDS,ACTION_FIELDS,stage_catalogue,stage_actions,review_package,save_private
from backend.ingestion.native_operational import hash_file,import_review
from backend.ingestion.native_review import ReviewError
from backend.ingestion.partial_scope import PartialScope,load_profile,normalize_incremental,mtbf_hours,candidate_mtbf
from backend.intelligence.common import RuleError
from backend.microsoft.sandbox import router
from backend.microsoft.copilot_bundle import build_bundle
from test_microsoft import identity,EQ,OUT  # noqa:F401
import test_native_review as fixtures
from test_native_operational import PARAMS
from test_p1_copilot_bundle import assert_projected,dispatch,templates

SCOPE=PartialScope(frozenset({EQ,"DEMO-02","DEMO-03","DEMO-04"}))


def write_book(path,fields,rows,*,header_row=1):
    w=Workbook()
    s=w.active
    s.title="Review"
    for _ in range(header_row-1):
        s.append([""])
    s.append(list(fields))
    for row in rows:
        s.append(row)
    w.save(path)


def sample_catalogue():
    return ["P100A-01","Pouch","P","Sample material","1","Sample category","00","01","A","Invented defect description"]


def sample_action():
    return ["draft-1","Demo asset","Channel X","Example defect","Invented family",8,100,1,
            "Approved trigger","Question","Confirm","Check", "Draft check","Unconfirmed cause","Human gate",
            "Evidence","Escalate","DRAFT","Not supplied"]


def test_master_intake_mapping_and_disabled_actions(tmp_path):
    c,a=tmp_path/"c.xlsx",tmp_path/"a.xlsx"
    write_book(c,CAT_FIELDS,[sample_catalogue()],header_row=2)
    write_book(a,ACTION_FIELDS,[sample_action()])
    cat=stage_catalogue(c,"Review")
    actions=stage_actions(a,"Review",{"Demo asset":EQ},SCOPE,{(EQ,"Example defect"),("DEMO-02","Example defect")})
    package=review_package(cat,actions,SCOPE,{(EQ,"Example defect"),("DEMO-02","Example defect")})
    assert package["summary"]["exact_observed_action_tags"]==1
    assert package["summary"]["approved_mappings"]==package["summary"]["executable_actions"]==0
    assert actions[0]["catalogue_codes"]==[] and not actions[0]["executable"]
    assert package["mapping_queue"][0]["draft_action_available"]
    assert not package["mapping_queue"][1]["draft_action_available"]
    target=tmp_path/"master-review.json"
    save_private(package,target)
    p=tmp_path/"scope.json"
    p.write_text(json.dumps({"version":"partial-scope-review-v1","equipment_ids":sorted(SCOPE.equipment_ids),
        "poll_minutes":15,"count_mode":"pending","updt_policy":"pending","library_sha256":sha256(target.read_bytes()).hexdigest()}))
    digest=sha256(p.read_bytes()).hexdigest()
    profile=load_profile(p,digest)
    assert profile.catalogue_count==1 and profile.library_counts[EQ]["draft_actions"]==1
    target.write_text("{}")
    with pytest.raises(RuleError,match="digest"):
        load_profile(p,digest)


@pytest.mark.parametrize("bad",["duplicate","component","formula","outside"])
def test_workbook_rejections(tmp_path,bad):
    c,a=tmp_path/"c.xlsx",tmp_path/"a.xlsx"
    row=sample_catalogue()
    if bad=="component":
        row[0]="P100B-01"
    if bad=="formula":
        row[-1]="=1+1"
    write_book(c,CAT_FIELDS,[row,row] if bad=="duplicate" else [row],header_row=2)
    write_book(a,ACTION_FIELDS,[sample_action()])
    with pytest.raises(ReviewError):
        if bad=="outside":
            stage_actions(a,"Review",{"Demo asset":"OTHER"},SCOPE,set())
        else:
            stage_catalogue(c,"Review")


def interval():
    return {"equipment_id":EQ,"start":"2025-01-01T00:00:00Z","end":"2025-01-01T00:15:00Z",
            "good":100,"partial":5,"tags":{"Invented tag":5},"source_id":"invented-source"}


def test_15_minute_incremental_intake_and_replay():
    row=interval()
    result=normalize_incremental([row,row],SCOPE,count_mode="incremental")
    assert len(result)==1 and result[0]["partial_rate"]=="4.761905"
    assert result[0]["source_id"]==row["source_id"]
    for mode in ("pending","cumulative"):
        with pytest.raises(RuleError,match="count_mode"):
            normalize_incremental([row],SCOPE,count_mode=mode)
    with pytest.raises(RuleError,match="conflicting"):
        normalize_incremental([row,dict(row,good=102)],SCOPE,count_mode="incremental")


@pytest.mark.parametrize("changes",[
    {"equipment_id":"OTHER"},{"end":"2025-01-02T00:00:00Z"},{"end":"2025-01-01T00:14:00Z"},
    {"good":True},{"good":0},{"partial":6},{"source_id":""},{"start":"2025-01-01T00:00:00"},
])
def test_invalid_intervals_are_not_guessed(changes):
    with pytest.raises(RuleError):
        normalize_incremental([dict(interval(),**changes)],SCOPE,count_mode="incremental")


def test_mtbf_formula_and_contiguous_stop_review():
    a=datetime(2025,1,1)
    stamps=[a+timedelta(minutes=15*i) for i in range(5)]
    rows=[{"starts_at":stamps[i],"ends_at":stamps[i+1],"classification":s}
          for i,s in enumerate(["RUN","UNPLANNED","UNPLANNED","RUN"])]
    assert mtbf_hours(3600,2)=="0.500000"
    assert mtbf_hours(3600,0) is None
    assert mtbf_hours(None,1) is None
    result=candidate_mtbf(rows,a,stamps[-1])
    assert result["candidate_updt_stops"]==1 and result["candidate_mtbf_hours"]=="0.500000"
    assert candidate_mtbf(rows[1:],a,stamps[-1])["candidate_mtbf_hours"] is None
    begin=candidate_mtbf(rows[1:],stamps[1],stamps[-1])
    assert begin["candidate_left_boundary_unplanned"] is True


@pytest.fixture
def replica(tmp_path,monkeypatch,request):
    scope=getattr(request,"param",SCOPE)
    n=len(scope.equipment_ids)
    fixture=fixtures.NativeReviewTest()
    fixture.setUp()
    try:
        original=deepcopy(fixture.doc["sources"])
        # Every invented machine shares the fixture shape; each logical source
        # and machine is distinct. The fifth machine/camera catalogue are excluded.
        for eq in sorted(scope.equipment_ids-{EQ}|{"DEMO-OTHER"}):
            for base in original[:2]:
                clone=deepcopy(base)
                clone["key"]+=":"+eq
                if clone["kind"]=="waste":
                    clone["equipment_by_sheet"]["Example"]["equipment"]=eq
                else:
                    clone["equipment_by_pair"]={'["Demo group","Demo machine"]':eq}
                fixture.doc["sources"].append(clone)
        fixture.save()
        fixture.run_stage()
        url=f"sqlite:///{tmp_path/'scope.sqlite'}"
        monkeypatch.setenv("APP_MODE","synthetic")
        monkeypatch.setenv("DATABASE_URL",url)
        migration.upgrade(Config("alembic.ini"),"head")
        engine=build_engine(url)
        with engine.begin() as c:
            for eq in scope.equipment_ids:
                c.execute(text("INSERT INTO equipment(id,code,name) VALUES(:e,:e,:e)"),{"e":eq})
        aliases={eq:eq for eq in scope.equipment_ids}
        result=import_review(engine,fixture.db,hash_file(fixture.db),aliases,offline_partial_scope=True,partial_scope_mode=scope.scope_mode)
        assert result["records"]=={"native_waste_reports":n,"native_waste_tags":n,
                                   "native_machine_intervals":2*n,"native_defect_catalogue":0}
        assert import_review(engine,fixture.db,hash_file(fixture.db),aliases,offline_partial_scope=True,partial_scope_mode=scope.scope_mode)["run"]=={"replayed":2*n}
        yield engine
        engine.dispose()
    finally:
        fixture.tearDown()


def test_scoped_authenticated_api_and_connector(replica,identity):  # noqa:F811
    verifier,token=identity
    app=FastAPI()
    app.include_router(router(replica,verifier,partial_scope=SCOPE))
    pack=build_bundle("partial-scope",*templates())
    assert pack["manifest.json"]["operations"]==["ReadNativeWasteEvidence"]
    assert len(pack["topics.json"]["topics"])==1
    assert "handoff" not in pack["topics.json"]["topics"][0]
    root="/api/v1/verified"
    with TestClient(app) as c:
        h={"Authorization":token()}
        workspace=c.get(root+"/workspace",headers=h).json()
        assert workspace["mode"]=="partial-scope-review" and workspace["write_enabled"] is False
        assert c.get(root+"/equipment",headers=h).json()[0]["id"]==EQ
        assert c.get(root+"/equipment",headers={"Authorization":token(OUT,"Waste.Operator")}).json()==[]
        assert c.get(root+"/native/evidence",params=PARAMS).status_code==401
        assert c.get(root+"/native/evidence",params={**PARAMS,"equipment_id":"DEMO-OTHER"},headers=h).status_code==403
        assert c.get(root+"/kpis",params=PARAMS,headers=h).status_code==404
        assert c.get(root+"/copilot/cases",params=PARAMS,headers=h).status_code==404
        assert c.post(root+"/cases",json={},headers=h).status_code==404
        dash=c.get(root+"/native/evidence",params=PARAMS,headers=h).json()
        assert dash["mode"]=="partial-scope-review" and dash["poll_minutes"]==15
        assert dash["days"][0]["waste"]["partial_rate"]=="7.407407"
        assert "whole_rate" not in dash["days"][0]["waste"]
        assert dash["days"][0]["machine"]["candidate_mtbf_hours"]=="9.000000"
        assert dash["days"][0]["machine"]["mtbf_hours"] is None
        shifts = dash["days"][0]["machine"]["shifts"]
        assert [shifts[str(i)]["candidate_updt_stops"] for i in (1,2,3)] == [0,1,1]
        assert shifts["2"]["candidate_mtbf_hours"] == "1.000000"
        assert dash["stop_windows"]["overall"]["stops"] == 1
        narrow = dict(PARAMS, start="2025-01-01T16:30:00Z", end="2025-01-01T18:00:00Z")
        sliced = c.get(root+"/native/evidence",params=narrow,headers=h).json()
        assert not sliced["days"] and not sliced["machine_window_complete"]
        assert sliced["stop_windows"]["overall"]["unplanned_stop_seconds"] == 5400
        assert sliced["stop_windows"]["overall"]["stops"] == 1
        assert [h["stops"] for h in sliced["stop_windows"]["hours"]] == [1,1]
        model=dispatch(c,pack,"ReadNativeWasteEvidence",PARAMS,authorization=token()).json()
        schema=pack["connector.swagger.json"]["paths"]["/copilot/native-evidence"]["get"]["responses"]["200"]["schema"]
        assert_projected(model,schema)
        assert "stop_windows" not in model
        assert "library_review" not in model and "candidate_mtbf_hours" not in model["days"][0]["machine"]
        assert model["recommendations"] is None and "Example defect" not in json.dumps(model)


def test_schedule_is_15_minutes_and_disabled_review():
    assert "param ingestSchedule string = '0 */15 * * * *'" in Path("infra/main.bicep").read_text()
    assert "INGEST_SCHEDULE=0 */15 * * * *" in Path("infra/private-dev.env.example").read_text()

@pytest.mark.parametrize("replica",[PartialScope(SCOPE.equipment_ids|frozenset(
    {"FUTURE-A","FUTURE-B","FUTURE-C","FUTURE-D"}),scope_mode="scale-review")],indirect=True)
def test_scale_review_replica_same_calculations(replica):
    with replica.connect() as c:
        assert c.execute(text("SELECT count(DISTINCT equipment_id) FROM native_waste_reports")).scalar()==8
        assert c.execute(text("SELECT count(*) FROM native_waste_reports WHERE equipment_id='DEMO-OTHER'")).scalar()==0
    from backend.intelligence.native_operational import evidence
    from backend.intelligence.cases import Principal
    ids=SCOPE.equipment_ids|frozenset({"FUTURE-A","FUTURE-B","FUTURE-C","FUTURE-D"})
    scope=PartialScope(ids,scope_mode="scale-review")
    a,b=(datetime.fromisoformat(PARAMS[k].replace("Z","+00:00")) for k in ("start","end"))
    for eq in ids:
        result=evidence(replica,Principal("reviewer","manager",frozenset({eq})),eq,a,b,partial_scope=scope)
        assert result["days"][0]["waste"]["partial_rate"]=="7.407407"
        assert result["days"][0]["machine"]["candidate_mtbf_hours"]=="9.000000"
        assert result["days"][0]["machine"]["mtbf_hours"] is None
        assert result["library_review"]["configured_equipment_count"]==8


def test_mixed_source_model_projection(replica,identity):  # noqa:F811
    from dataclasses import replace
    from backend.ingestion.mixed_feed_review import build_review
    from test_mixed_feed_review import hourly_document,CODE
    verifier,token=identity
    scope=replace(SCOPE,catalogue_count=1,eligible_action_codes=frozenset({CODE}))
    scope=replace(scope,feed_review=build_review(hourly_document(),scope,confirmed_waste=True))
    app=FastAPI()
    app.include_router(router(replica,verifier,partial_scope=scope))
    pack=build_bundle("partial-scope",*templates())
    with TestClient(app) as c:
        dash=c.get("/api/v1/verified/native/evidence",params=PARAMS,headers={"Authorization":token()}).json()
        assert dash["source_freshness"]["waste"]["update_minutes"]==60
        assert dash["source_freshness"]["quality"]["update_minutes"]==15
        assert dash["source_review"]["waste"]["available_intervals"]==2
        assert dash["source_review"]["quality"]["intervals"][0]["eligible_defect_count"]==3
        model=dispatch(c,pack,"ReadNativeWasteEvidence",PARAMS,authorization=token()).json()
        schema=pack["connector.swagger.json"]["paths"]["/copilot/native-evidence"]["get"]["responses"]["200"]["schema"]
        assert_projected(model,schema)
        assert CODE not in json.dumps(model)
        assert model["quality_events"] is None and model["recommendations"] is None
