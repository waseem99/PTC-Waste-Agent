"""Independent minute ledger for synthetic shift, day, hour and multi-day checks."""
from collections import Counter
from datetime import datetime, timedelta
from decimal import Decimal
import json

import pytest

from backend.ingestion.fleet import records
from backend.ingestion.partial_scope import candidate_mtbf
from backend.ingestion.stop_windows import stop_windows
from backend.intelligence.native_operational import daily_machine
from qa.reconcile_feed import reconcile

BASE = datetime(2020,1,1)


def at(minute):
    return BASE + timedelta(minutes=minute)


def ratio(run, count):
    return (Decimal(run)/(60*count)).quantize(Decimal("0.000001")) if run and count else None


@pytest.mark.parametrize("machine", range(1,5))
def test_minute_ledger(machine):
    # Independent episode IDs persist through hourly splits, shift change and midnight.
    ledger = ["run"]*2880
    for start, end, identity in [(55,65,"a"), (480-machine,480+machine,"b"),
                                 (600,620,"planned"), (960,1020,"c"),
                                 (1435,1445,"d"), (2000,2005,"e"), (2006,2010,"f")]:
        ledger[start:end] = [identity]*(end-start)

    def control(left,right):
        part = ledger[left:right]
        run = part.count("run")
        down = len(part)-run-part.count("planned")
        count = len(set(part)-{"run","planned"})
        return run,down,count,ratio(run,count)

    spans=[]
    for day in (0,1440):
        left=day
        states=[]
        while left < day+1440:
            right=left+1
            while right<day+1440 and ledger[right]==ledger[left] and right%60:
                right+=1
            kind={"run":"RUN","planned":"PLANNED"}.get(ledger[left],"UNPLANNED")
            spans.append((at(left),at(right),kind))
            shift=1+(left-day)//480
            states.append(dict(starts_at=at(left),ends_at=at(right),window_start=at(day),window_end=at(day+1440),
                               duration_seconds=(right-left)*60,classification=kind,source_id="invented",
                               start_shift=shift,shift_slices=json.dumps({str(shift):(right-left)*60}),
                               process_failure_flag=False))
            left=right
        result=daily_machine(states,at(day),at(day+1440),review=True)
        overall=candidate_mtbf(states,at(day),at(day+1440))
        run,down,count,mtbf=control(day,day+1440)
        assert (result["running_seconds"],result["unplanned_stop_seconds"])==(run*60,down*60)
        assert (overall["candidate_updt_stops"],overall["candidate_mtbf_hours"])==(count,str(mtbf) if mtbf is not None else None)
        for i in range(3):
            row=result["shifts"][str(i+1)]
            run,down,count,mtbf=control(day+480*i,day+480*(i+1))
            assert (row["RUN_seconds"],row.get("UNPLANNED_seconds",0))==(run*60,down*60)
            assert (row["candidate_updt_stops"],row["candidate_mtbf_hours"])==(count,str(mtbf) if mtbf is not None else None)
        hours=stop_windows(spans,at(day),at(day+1440))["hours"]
        assert len(hours)==24
        for i,h in enumerate(hours):
            run,down,count,mtbf=control(day+i*60,day+(i+1)*60)
            assert (h["running_seconds"],h["unplanned_stop_seconds"],h["stops"],h["mtbf_hours"])==(run*60,down*60,count,mtbf)
    combined=stop_windows(spans,at(0),at(2880))["overall"]
    run,down,count,mtbf=control(0,2880)
    assert (combined["running_seconds"],combined["unplanned_stop_seconds"],combined["stops"],combined["mtbf_hours"])==(run*60,down*60,6,mtbf)


def test_all_fleet_sources_against_independent_controls():
    def envelope(record):
        return dict(revision=1,previous_revision=None,record=record)
    controls,rows,batches=[],[],[]
    for i,(good,partial,quality) in enumerate([(1430,70,127),(1746,54,191),(1890,110,255),(2340,60,319)],1):
        eq=f"DEMO-0{i}"
        controls.append(dict(equipment_id=eq,good=good,partial=partial,quality=quality))
        source=records(eq)
        for r in source["waste"]:
            rows.append(envelope(dict(equipment_id=eq,source_id=r["id"],start=r["start"],end=r["end"],
                                      good=r["production"]-r["waste"],partial=r["waste"],tags=r["tags"])))
        for r in source["quality"]:
            start=datetime.fromisoformat(r["timestamp"])
            event=dict(event_id=r["id"],observed_at=r["timestamp"],defect_code=r["defect"],count=r["quantity"])
            batches.append(envelope(dict(equipment_id=eq,source_id=r["id"],start=r["timestamp"],
                                         end=(start+timedelta(minutes=15)).isoformat(),events=[event])))
    period=dict(start="2020-01-01T00:00:00Z",end="2020-01-01T16:00:00Z")
    feed=dict(version="mixed-source-review-v1",
              waste=dict(**period,unit="pieces",count_mode="incremental",timestamp_position="range",rows=rows),
              quality=dict(**period,batches=batches))
    result=reconcile(dict(controls=controls,unit="pieces",feed=feed))
    assert result["matched"]
    assert [m["waste"]["partial_rate"] for m in result["machines"]]==["4.666667","3.000000","5.500000","2.500000"]
    assert Counter(m["quality"]["received_intervals"] for m in result["machines"])=={64:4}


def test_longest_episode_is_contiguous_clipped_and_requires_complete_coverage():
    spans = [(at(0), at(20), "UNPLANNED"), (at(20), at(40), "UNPLANNED"),
             (at(40), at(50), "RUN"), (at(50), at(70), "UNPLANNED")]
    result = stop_windows(spans, at(10), at(70))
    assert result["overall"]["stops"] == 2
    assert result["overall"]["longest_stop_seconds"] == 30 * 60
    assert [h["longest_stop_seconds"] for h in result["hours"]] == [1800, 600]
    assert stop_windows(spans, at(0), at(80))["overall"]["longest_stop_seconds"] is None
    assert stop_windows(spans, at(40), at(50))["overall"]["longest_stop_seconds"] is None
