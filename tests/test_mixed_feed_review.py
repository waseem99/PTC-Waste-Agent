"""Synthetic regression coverage for independent evidence windows and revisions."""
from copy import deepcopy
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from backend.ingestion.mixed_feed_review import build_review, evidence_projection, source_rows
from backend.ingestion.partial_scope import PartialScope, interval_time
from backend.intelligence.common import RuleError

START="2025-01-01T07:00:00Z"
END="2025-01-01T09:00:00Z"
EQ="DEMO-01"
CODE="SYNTHETIC-01"
SCOPE=PartialScope(frozenset({EQ,"DEMO-02","DEMO-03","DEMO-04"}),catalogue_count=1,eligible_action_codes=frozenset({CODE}))


def at(minutes):
    return (datetime.fromisoformat(START)+timedelta(minutes=minutes)).isoformat().replace("+00:00","Z")


def envelope(record,revision=1):
    return {"revision":revision,"previous_revision":revision-1 if revision>1 else None,"record":record}


def synthetic_document():
    waste=[envelope({"equipment_id":EQ,"timestamp":at(i),"good":g,"partial":p,
                     "tags":{"invented":p},"source_id":"synthetic-waste"})
           for i,g,p in ((0,100,5),(60,200,20))]
    quality=[envelope({"equipment_id":EQ,"start":at(i*15),"end":at((i+1)*15),
                       "source_id":"synthetic-quality","events":[] if i!=0 else [
                           {"event_id":"invented-one","observed_at":at(1),"defect_code":CODE,"count":3},
                           {"event_id":"invented-two","observed_at":at(2),"defect_code":"OTHER-SYNTH","count":2}]})
             for i in range(8) if i!=3]
    return {"version":"mixed-source-review-v1","waste":{"rows":waste,"count_mode":"incremental",
            "timestamp_position":"start","start":START,"end":END,"unit":"synthetic-count"},
            "quality":{"batches":quality,"start":START,"end":END}}


def test_independent_coverage_weighted_waste_explicit_zero_and_missing_quality():
    review=build_review(synthetic_document(),SCOPE)
    a,b=interval_time(START),interval_time(END)
    waste=source_rows(review["waste"],EQ,a,b,kind="waste")
    quality=source_rows(review["quality"],EQ,a,b,kind="quality")
    assert (waste["available_intervals"],waste["expected_intervals"])==(2,2)
    assert waste["totals"]=={"good":300,"partial":25,"partial_rate":"7.692308"}
    assert (quality["available_intervals"],quality["expected_intervals"])==(7,8)
    assert quality["totals"] is None
    assert quality["intervals"][0]["eligible_defect_count"]==3
    assert quality["intervals"][0]["defect_count"]==5
    assert quality["intervals"][1]["defect_count"]==0
    assert source_rows(review["waste"],"DEMO-02",a,b,kind="waste")["totals"] is None
    scope=replace(SCOPE,feed_review=review)
    projected=evidence_projection(scope,EQ,a,b,[],datetime(2025,1,1,9,30,tzinfo=timezone.utc),model=True)
    assert projected["source_freshness"]["waste"]["status"]=="within_cadence"
    assert projected["source_freshness"]["quality"]["status"]=="overdue"
    assert projected["source_freshness"]["states"]["update_minutes"] is None
    assert "defect_counts" not in projected["source_review"]["quality"]["intervals"][0]


def test_corrected_revision_replay_conflict_and_history_gap():
    document=synthetic_document()
    first=document["waste"]["rows"][0]
    corrected=envelope(dict(first["record"],partial=6,tags={"invented":6}),2)
    document["waste"]["rows"] += [corrected,deepcopy(corrected)]
    review=build_review(document,SCOPE)["waste"]
    assert review["revision_review"]["corrections"]==1
    assert review["revision_review"]["duplicates"]==1
    assert review["intervals"][0]["partial"]==6
    conflict=deepcopy(corrected)
    conflict["record"]["good"]=99
    document["waste"]["rows"].append(conflict)
    with pytest.raises(RuleError,match="conflicting_revision"):
        build_review(document,SCOPE)
    document["waste"]["rows"]=[corrected]
    with pytest.raises(RuleError,match="revision_history_gap"):
        build_review(document,SCOPE)


def test_off_grid_duplicate_event_and_out_of_scope_rejected():
    document=synthetic_document()
    document["waste"]["rows"][0]["record"]["timestamp"]=at(15)
    with pytest.raises(RuleError):
        build_review(document,SCOPE)
    document=synthetic_document()
    document["quality"]["batches"][1]["record"]["events"]=[{
        "event_id":"invented-one","observed_at":at(16),"defect_code":CODE,"count":3}]
    with pytest.raises(RuleError,match="quality_event_repeated"):
        build_review(document,SCOPE)
    document=synthetic_document()
    document["quality"]["batches"][0]["record"]["equipment_id"]="OUTSIDE"
    with pytest.raises(RuleError,match="forbidden"):
        build_review(document,SCOPE)


def test_cumulative_hourly_gap_is_not_fabricated():
    document=synthetic_document()
    w=document["waste"]
    w.update(count_mode="cumulative",timestamp_position="snapshot")
    w["rows"]=[envelope({"equipment_id":EQ,"timestamp":at(i),"good":g,"partial":p,
                         "tags":{"invented":p},"source_id":"synthetic-waste","counter_epoch":"invented"})
               for i,g,p in ((0,1000,20),(120,1500,45))]
    result=build_review(document,SCOPE)["waste"]
    assert result["intervals"]==[]
    assert result["withheld"]["missing_adjacent_baseline"]==1


def hourly_document():
    document = synthetic_document()
    waste = document["waste"]
    waste["timestamp_position"] = "range"
    for index, entry in enumerate(waste["rows"]):
        row = entry["record"]
        row["start"] = row.pop("timestamp")
        row["end"] = at(60 * (index + 1))
    return document


def test_hourly_ranges_sum_decreasing_counts_once_with_offset_replay_and_correction():
    document = hourly_document()
    rows = document["waste"]["rows"]
    first, second = rows
    replay = deepcopy(first)
    replay["record"].update(start="2025-01-01T12:00:00+05:00", end="2025-01-01T13:00:00+05:00")
    corrected = envelope(dict(second["record"], good=40, partial=2, tags={"invented": 2},
                              source_id="reissued"), 2)
    rows[:] = [corrected, replay, first, second, deepcopy(corrected)]
    original = deepcopy(document)
    result = build_review(document, SCOPE, confirmed_waste=True)
    waste = result["waste"]
    assert [row["partial"] for row in waste["intervals"]] == [5, 2]
    assert waste["revision_review"]["duplicates"] == 2
    assert waste["revision_review"]["corrections"] == 1
    assert waste["intervals"][1]["lineage"][0]["source_id"] == "reissued"
    assert waste["equipment"][EQ]["totals"] == {
        "good": 140, "partial": 7, "partial_rate": "4.761905", "tags": {"invented": 7}}
    assert result["quality"] == build_review(synthetic_document(), SCOPE)["quality"]
    assert (waste["interval_minutes"], result["quality"]["interval_minutes"]) == (60, 15)
    assert document == original


@pytest.mark.parametrize("change", [
    {"start": None}, {"end": None}, {"end": "invalid"}, {"start": "2025-01-01T07:00:00"},
    {"end": at(0)}, {"end": at(-60)}, {"end": at(15)}, {"end": at(120)},
    {"start": at(30), "end": at(90)},  # overlaps the next hour
    {"start": at(-60), "end": at(0)}, {"timestamp": at(0)}, {"counter_epoch": "epoch"},
])
def test_invalid_or_overlapping_report_range_fails_closed(change):
    document = hourly_document()
    document["waste"]["rows"][0]["record"].update(change)
    with pytest.raises(RuleError):
        build_review(document, SCOPE)


def test_hourly_gap_is_unknown_even_when_another_machine_delivers_and_one_hour_is_zero():
    document = hourly_document()
    waste = document["waste"]
    waste["end"] = at(180)
    waste["rows"][1]["record"]["equipment_id"] = "DEMO-02"
    waste["rows"].append(envelope(dict(waste["rows"][0]["record"], start=at(120), end=at(180),
                                       good=0, partial=0, tags={})))
    report = build_review(document, SCOPE)["waste"]
    assert report["equipment"][EQ]["missing_intervals"] == 1
    assert report["equipment"][EQ]["totals"] is None
    assert report["equipment"]["DEMO-02"]["missing_intervals"] == 2
    projected = source_rows(report, EQ, interval_time(START), interval_time(at(180)), kind="waste")
    assert projected["totals"] is None and projected["available_intervals"] == 2
    assert projected["intervals"][1]["partial_rate"] is None
    assert projected["intervals"][1]["partial"] == 0


def test_range_rejects_conflicting_replay_broken_replacement_and_snapshot_mode():
    document = hourly_document()
    waste = document["waste"]
    record = dict(waste["rows"][0]["record"], good=25)
    waste["rows"].append(envelope(record))
    with pytest.raises(RuleError, match="conflicting_revision"):
        build_review(document, SCOPE)
    waste["rows"][-1] = envelope(record, 3)
    with pytest.raises(RuleError, match="revision_history_gap"):
        build_review(document, SCOPE)
    waste["count_mode"] = "cumulative"
    with pytest.raises(RuleError, match="timestamp_position"):
        build_review(document, SCOPE)


@pytest.mark.parametrize("kind", ["waste", "quality"])
def test_late_missing_window_corrected_replayed_and_stale(kind):
    """A fresh last report alone cannot establish continuity."""
    document = hourly_document()
    a, b = interval_time(START), interval_time(END)
    batches = document["quality"]["batches"]
    batches.append(envelope(dict(batches[1]["record"], start=at(45), end=at(60))))
    feed = document["waste"]["rows"] if kind == "waste" else batches
    delayed = feed.pop(0)

    def snapshot():
        review = build_review(document, SCOPE, confirmed_waste=True)
        scope = replace(SCOPE, feed_review=review)
        return evidence_projection(scope, EQ, a, b, [], datetime(2025, 1, 1, 11, tzinfo=timezone.utc))

    partial = snapshot()
    assert partial["source_review"][kind]["totals"] is None
    assert partial["source_review"][kind]["complete"] is False
    assert partial["source_freshness"][kind]["status"] == "overdue"
    other = "quality" if kind == "waste" else "waste"
    assert partial["source_review"][other]["complete"] is True
    corrected = deepcopy(delayed["record"])
    if kind == "waste":
        corrected.update(partial=3, tags={"invented": 3})
    else:
        corrected["events"][0]["count"] = 7
    feed.extend([envelope(corrected, 2), delayed, deepcopy(delayed), envelope(corrected, 2)])
    complete = snapshot()
    feed.reverse()
    assert snapshot() == complete
    status = complete["source_review"][kind]
    assert status["complete"] is True
    assert status["totals"]["partial" if kind == "waste" else "defect_count"] == (23 if kind == "waste" else 9)
    assert complete["source_review"][other] == partial["source_review"][other]


def test_duplicate_cannot_mask_missing_interval_in_projected_snapshot():
    a, b = interval_time(START), interval_time(END)
    review = build_review(hourly_document(), SCOPE, confirmed_waste=True)["waste"]
    review["intervals"][1] = deepcopy(review["intervals"][0])
    result = source_rows(review, EQ, a, b, kind="waste")
    assert not result["complete"] and result["totals"] is None
