"""Synthetic timestamp, counter and completeness rehearsal; never client data."""
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from backend.ingestion.interval_review import review_feed, review_mtbf_policy
from backend.ingestion.partial_scope import PartialScope
from backend.intelligence.common import RuleError

SCOPE=PartialScope(frozenset({"DEMO-01","DEMO-02","DEMO-03","DEMO-04"}))
START="2025-01-01T00:00:00Z"
END="2025-01-01T00:30:00Z"


def row(stamp=START,eq="DEMO-01",good=100,partial=5,**extra):
    return {"equipment_id":eq,"timestamp":stamp,"good":good,"partial":partial,
            "tags":{"invented":partial},"source_id":"synthetic-"+eq,**extra}


def feed(rows,mode="incremental",position="start",scope=SCOPE,**kwargs):
    return review_feed(rows,scope,count_mode=mode,timestamp_position=position,
                       start=kwargs.pop("start",START),end=kwargs.pop("end",END),
                       unit="synthetic-count",**kwargs)


def test_incremental_start_end_offsets_replay_and_weighted_coverage():
    a=row()
    b=row("2025-01-01T00:15:00Z",good=200,partial=20)
    start=feed([b,a,a])
    end=feed([dict(a,timestamp="2025-01-01T05:15:00+05:00"),
              dict(b,timestamp=END)],position="end")
    assert start["intervals"]==end["intervals"]
    assert start["duplicate_rows"]==1
    assert start["equipment"]["DEMO-01"]["complete"] is True
    total=start["equipment"]["DEMO-01"]["totals"]
    assert total=={"good":300,"partial":25,"partial_rate":"7.692308","tags":{"invented":25}}
    assert start["equipment"]["DEMO-02"]["totals"] is None
    assert start["equipment"]["DEMO-02"]["missing_intervals"]==2
    assert start["scope_complete"] is False
    assert start["production_eligible"] is False


def test_cumulative_same_epoch_and_explicit_baseline():
    a=row(good=500,partial=20,counter_epoch="baseline")
    b=row("2025-01-01T00:15:00Z",good=600,partial=25,counter_epoch="baseline")
    c=row(END,good=800,partial=45,counter_epoch="baseline")
    complete=feed([c,a,b,a],"cumulative","snapshot")
    assert len(complete["intervals"])==2 and complete["duplicate_rows"]==1
    assert complete["equipment"]["DEMO-01"]["totals"]["partial_rate"]=="7.692308"
    assert len(complete["intervals"][0]["lineage"])==2
    missing=feed([b,c],"cumulative","snapshot")
    assert len(missing["intervals"])==1 and missing["equipment"]["DEMO-01"]["totals"] is None


def test_cumulative_gap_reset_no_interpolation_or_counter_guess():
    a=row(good=500,partial=20,counter_epoch="old")
    c=row(END,good=800,partial=45,counter_epoch="old")
    gap=feed([a,c],"cumulative","snapshot")
    assert not gap["intervals"] and gap["equipment"]["DEMO-01"]["missing_intervals"]==2
    b=row("2025-01-01T00:15:00Z",good=10,partial=1,counter_epoch="new")
    c=dict(c,good=110,partial=6,tags={"invented":6},counter_epoch="new")
    reset=feed([a,b,c],"cumulative","snapshot")
    assert len(reset["intervals"])==1 and reset["withheld"]["counter_epoch_changed"]==1
    assert reset["equipment"]["DEMO-01"]["totals"] is None


@pytest.mark.parametrize("bad",[
    {"timestamp":"2025-01-01T00:00:00"},{"timestamp":"2025-01-01T00:01:00Z"},
    {"timestamp":"2025-01-01T01:00:00Z"},{"equipment_id":"OTHER"},{"equipment_id":[]},
    {"tags":{"invented":4}},{"good":True},{"partial":-1},{"source_id":""},{"counter_epoch":"unexpected"},
])
def test_invalid_incremental_fail_closed(bad):
    with pytest.raises(RuleError):
        feed([dict(row(),**bad)])


def test_conflicting_revision_and_cumulative_decrease_or_tag_change():
    a=row()
    with pytest.raises(RuleError,match="conflicting"):
        feed([a,dict(a,good=101)])
    a=row(good=500,partial=20,counter_epoch="epoch")
    b=row("2025-01-01T00:15:00Z",good=490,partial=21,counter_epoch="epoch")
    with pytest.raises(RuleError,match="decrease"):
        feed([a,b],"cumulative","snapshot")
    b=dict(b,good=600,tags={"other":21})
    with pytest.raises(RuleError,match="tag_schema"):
        feed([a,b],"cumulative","snapshot")


@pytest.mark.parametrize("mode,position",[("pending","start"),("incremental","pending"),("cumulative","end"),("incremental","snapshot")])
def test_explicit_contract_only(mode,position):
    with pytest.raises(RuleError):
        feed([],mode,position)


def test_eight_machine_full_day_coverage_and_input_bounds():
    scope=PartialScope(frozenset("INVENTED-"+str(i) for i in range(8)),scope_mode="scale-review")
    a=datetime.fromisoformat(START)
    rows=[row((a+timedelta(minutes=15*i)).isoformat(),eq) for eq in scope.equipment_ids for i in range(96)]
    result=feed(rows,scope=scope,end="2025-01-02T00:00:00Z")
    assert result["scope_complete"] and len(result["intervals"])==768
    assert all(v["totals"]["good"]==9600 for v in result["equipment"].values())
    with pytest.raises(RuleError,match="window"):
        feed([],scope=scope,end="2025-02-01T00:00:00Z")


def test_zero_counts_are_not_a_numeric_rate():
    r=feed([row(good=0,partial=0),row("2025-01-01T00:15:00Z",good=0,partial=0)])
    assert r["equipment"]["DEMO-01"]["totals"]["partial_rate"] is None


def test_mtbf_policy_review_boundary_unknown_and_complete():
    a=datetime(2025,1,1)
    intervals=[{"starts_at":a+timedelta(minutes=15*i),"ends_at":a+timedelta(minutes=15*(i+1)),
                "classification":s} for i,s in enumerate(["UNPLANNED","RUN","UNPLANNED","RUN"])]
    end=a+timedelta(hours=1)
    unknown=review_mtbf_policy(intervals,a,end,left_state=None)
    assert unknown["touching"]["stops"]==2 and unknown["starting"]["stops"] is None
    carry=review_mtbf_policy(intervals,a,end,left_state="UNPLANNED")
    assert carry["starting"]=={"stops":1,"mtbf_hours":"0.500000"}
    assert carry["touching"]=={"stops":2,"mtbf_hours":"0.250000"}
    assert carry["official_mtbf_hours"] is None
    assert review_mtbf_policy(intervals,a,end,left_state="RUN")["starting"]["stops"]==2
    assert review_mtbf_policy(intervals[1:],a,end,left_state="RUN")["touching"]["stops"] is None


def test_browser_routes_and_disabled_cadence_config():
    config=Path("frontend/playwright.config.ts").read_text()
    assert 'testMatch:"dashboard.spec.ts"' in config
    native=Path("frontend/playwright.native.config.ts").read_text()
    assert '?"partial-scope.spec.ts":"native.spec.ts"' in native
    docker=Path("Dockerfile.functions-private-dev").read_text()
    assert 'INGEST_SCHEDULE="0 */15 * * * *"' in docker
    assert "AzureWebJobs.poll.Disabled=true" in docker and "CONNECTOR_MODE=disabled" in docker


def test_unconfirmed_stop_categories_and_carry_in():
    from backend.ingestion.interval_review import review_stop_variants
    a = datetime(2025, 1, 1, 11)
    def row(i, j, state, default=False):
        return dict(starts_at=a+timedelta(minutes=i), ends_at=a+timedelta(minutes=j),
                    classification=state, default_stop=default)
    rows = [row(-5,5,"UNPLANNED"), row(5,15,"RUN"), row(15,25,"PLANNED"),
            row(25,30,"UNPLANNED",True), row(30,60,"RUN")]
    end = a + timedelta(hours=1)
    result = review_stop_variants(rows, a, end)
    included = result["include_default"]
    assert included["touching"]["stops"] == 2 and included["starting"]["stops"] == 1
    assert included["uptime_seconds"] == 2400 and included["official_mtbf_hours"] is None
    excluded = result["exclude_default"]
    assert excluded["uptime_seconds"] == 2400 and excluded["starting"]["mtbf_hours"] is None
    assert excluded["touching"]["stops"] == 1 and not excluded["policy_approved"]
    assert review_stop_variants(rows[1:], a, end)["include_default"]["uptime_seconds"] is None
    rows[0]["default_stop"] = "false"
    with pytest.raises(RuleError):
        review_stop_variants(rows, a, end)


def test_incremental_partial_agrees_with_synthetic_total_production():
    """Bridge two distinct source schemas only when production includes the waste."""
    from backend.ingestion.fleet import records
    rows = []
    for eq in sorted(SCOPE.equipment_ids):
        for item in records(eq)["waste"]:
            rows.append(dict(equipment_id=eq, start=item["start"], end=item["end"],
                             good=item["production"]-item["waste"], partial=item["waste"],
                             tags=item["tags"], source_id=item["id"]))
    result = review_feed(rows + [rows[1]], SCOPE, count_mode="incremental", timestamp_position="range",
                         start="2020-01-01T00:00:00Z", end="2020-01-01T16:00:00Z",
                         unit="synthetic-count", interval_minutes=60)
    assert result["duplicate_rows"] == 1 and result["scope_complete"]
    assert len(result["intervals"]) == 64
    for i,(good, waste, rate) in enumerate([(1430,70,"4.666667"),(1746,54,"3.000000"),
                                           (1890,110,"5.500000"),(2340,60,"2.500000")], 1):
        totals = result["equipment"][f"DEMO-0{i}"]["totals"]
        assert (totals["good"], totals["partial"], totals["partial_rate"]) == (good,waste,rate)


def test_hourly_boundary_carries_downtime_without_double_counting_start():
    from backend.ingestion.interval_review import review_stop_variants
    t = datetime(2025,1,1,11)
    def state(a,b,kind):
        return dict(starts_at=t+timedelta(minutes=a), ends_at=t+timedelta(minutes=b),
                    classification=kind, default_stop=False)
    rows = [state(-60,-5,"RUN"),state(-5,0,"UNPLANNED"),state(0,5,"UNPLANNED"),state(5,60,"RUN")]
    def window(a,b):
        return review_stop_variants(rows,t+timedelta(minutes=a),t+timedelta(minutes=b))["include_default"]
    assert window(-60,0)["starting"] == {"stops":1,"mtbf_hours":"0.916667"}
    assert window(0,60)["starting"] == {"stops":0,"mtbf_hours":None}
    assert window(0,60)["touching"] == {"stops":1,"mtbf_hours":"0.916667"}
    assert window(-60,60)["starting"] == {"stops":1,"mtbf_hours":"1.833333"}
    assert window(-60,60)["official_mtbf_hours"] is None
    assert [window(a,b)["selected"]["stops"] for a,b in [(-60,0),(0,60),(-60,60)]] == [1,1,1]
    assert window(0,60)["selected"]["mtbf_hours"] == "0.916667"


def test_stop_windows_across_days_boundaries_and_missing_history():
    from backend.ingestion.stop_windows import stop_windows
    t = datetime(2025,1,2)
    def at(minutes):
        return t + timedelta(minutes=minutes)
    def window(spans):
        return stop_windows([(at(a), at(b), kind) for a,b,kind in spans], at(-60), at(60))
    stop = "UNPLANNED"
    rows = [(-65,-60,stop),(-60,-5,"RUN"),(-5,0,stop),(0,5,stop),(5,60,"RUN"),(60,70,stop)]
    report = window(rows)
    assert [x["stops"] for x in report["hours"]] == [1,1]
    assert report["overall"]["stops"] == 1
    assert report["overall"]["unplanned_stop_seconds"] == 600
    assert report["overall"]["running_seconds"] == 6600
    split = window([(-60,-40,stop),(-40,-35,"PLANNED"),(-35,10,stop),(10,60,"RUN")])
    assert split["overall"]["stops"] == 2
    assert split["overall"]["planned_stop_seconds"] == 300
    assert [x["stops"] for x in split["hours"]] == [2,1]
    for bad in [[], [(0,5,"UNKNOWN")], [(0,6,stop)]]:
        incomplete = window(rows[:3] + bad + rows[4:])
        assert incomplete["overall"]["stops"] is None
        assert incomplete["overall"]["mtbf_hours"] is None
        assert incomplete["hours"][0]["stops"] == 1
        assert incomplete["hours"][1]["stops"] is None
