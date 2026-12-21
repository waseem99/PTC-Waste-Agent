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
