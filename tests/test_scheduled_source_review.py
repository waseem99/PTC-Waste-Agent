"""Exercise independent clocks through real synthetic SQLite connector leases."""
from datetime import datetime, timedelta, timezone

import pytest

from backend.ingestion.source_cadence import SourceCadences
from backend.ingestion.synthetic import json_bytes
from backend.microsoft.cadence_review import tick
from backend.microsoft.graph import GraphError
from backend.microsoft.mock import FixtureReader
from test_microsoft import A,EQ,manifest,workbook,make_fixture,scalar
from test_microsoft import db  # noqa:F401


def test_independent_checkpoint_schedules_and_retry(db,tmp_path,monkeypatch):  # noqa:F811
    waste=make_fixture(tmp_path/"w",{"w":dict(manifest(),file="w.xlsx")},{"w":workbook()})
    quality=make_fixture(tmp_path/"q",{"q":dict(manifest("quality","json"),file="q.json")},
                         {"q":json_bytes([dict(id="invented-q",equipment=EQ,defect="D-A",timestamp=A.isoformat(),quantity=2)])})
    states=make_fixture(tmp_path/"s",{"s":dict(manifest("states","json"),file="s.json")},{"s":b"[]"})
    waste=FixtureReader(waste.root,alias="invented-waste")
    quality=FixtureReader(quality.root,alias="invented-quality")
    states=FixtureReader(states.root,alias="invented-states")
    clock=datetime(2025,1,1,10,tzinfo=timezone.utc)
    monkeypatch.setattr("backend.microsoft.pipeline.timestamp",lambda:clock.replace(tzinfo=None))
    config=SourceCadences()
    def run():
        return {r["kind"]:r["status"] for r in tick(db[0],[waste,quality,states],cadences=config,now=clock)["sources"]}
    assert run()=={"waste":"success","quality":"success","states":"cadence_unconfirmed"}
    assert run()=={"waste":"not_due","quality":"not_due","states":"cadence_unconfirmed"}
    clock+=timedelta(minutes=15)
    original=quality.delta
    def broken(_checkpoint):
        raise GraphError("fixture_transport_error")
    quality.delta=broken
    assert run()=={"waste":"not_due","quality":"failed","states":"cadence_unconfirmed"}
    quality.delta=original
    assert run()=={"waste":"not_due","quality":"success","states":"cadence_unconfirmed"}
    assert scalar(db,"SELECT COUNT(*) FROM connector_runs")==4
    clock+=timedelta(minutes=45)
    assert run()=={"waste":"success","quality":"success","states":"cadence_unconfirmed"}
    assert scalar(db,"SELECT COUNT(*) FROM connector_runs")==6
    assert scalar(db,"SELECT COUNT(*) FROM connector_state")==2
    with pytest.raises(GraphError,match="independent_source_manifest"):
        tick(db[0],[waste,waste],cadences=config,now=clock)


def test_function_dispatcher_uses_independent_fixture_contract(db,tmp_path,monkeypatch):  # noqa:F811
    import json
    from functions import function_app as fn
    from backend.microsoft import cadence_review
    waste=make_fixture(tmp_path/"w",{"w":dict(manifest(),file="w.xlsx")},{"w":workbook()})
    quality=make_fixture(tmp_path/"q",{"q":dict(manifest("quality","json"),file="q.json")},
                         {"q":json_bytes([dict(id="invented-q",equipment=EQ,defect="D-A",timestamp=A.isoformat(),quantity=2)])})
    monkeypatch.setattr(fn,"REVIEW_MARKER",tmp_path/"absent.json")
    monkeypatch.setenv("CONNECTOR_MODE","mock")
    monkeypatch.setenv("CONNECTOR_CADENCE_FIXTURES",json.dumps({"waste":str(waste.root),"quality":str(quality.root)}))
    monkeypatch.setenv("CONNECTOR_SOURCE_CADENCES",json.dumps({"waste":60,"quality":15,"states":None}))
    clock=datetime(2025,1,1,10,tzinfo=timezone.utc)
    monkeypatch.setattr("backend.microsoft.pipeline.timestamp",lambda:clock.replace(tzinfo=None))
    real_tick=cadence_review.tick
    monkeypatch.setattr(cadence_review,"tick",lambda engine,readers,*,cadences,now:real_tick(
        engine,readers,cadences=cadences,now=clock))
    def run():
        result=fn.run_poll()
        assert result["production_authorized"] is False
        return {r["kind"]:r["status"] for r in result["sources"]}
    assert run()=={"waste":"success","quality":"success"}
    clock+=timedelta(minutes=15)
    assert run()=={"waste":"not_due","quality":"success"}
    assert scalar(db,"SELECT COUNT(*) FROM connector_runs")==3
    # A real or production connector must not accept synthetic cadence settings.
    monkeypatch.setenv("CONNECTOR_MODE","private-dev")
    with pytest.raises(RuntimeError,match="restricted"):
        fn.run_poll()
    assert scalar(db,"SELECT COUNT(*) FROM connector_runs")==3
