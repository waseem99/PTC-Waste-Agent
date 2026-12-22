"""Synthetic observation compliance and failure-event MTBF, with explicit unknowns."""
from collections import defaultdict
from datetime import timedelta, timezone
from decimal import Decimal
from sqlalchemy import select
from backend.intelligence.common import reflected,guard,window,pct,rounded,RuleError, begin_read
from backend.ingestion.runtime import active_facts
from backend.intelligence.targets import source_is_rejected

def seconds(a,b):
    return Decimal(str((b-a).total_seconds()))

def quality_metrics(engine,equipment_id,start,end,*,quarter_hours=False):
    guard(engine)
    a,b=window(start,end)
    with engine.connect() as conn:
        begin_read(conn)
        return quality_metrics_in_tx(conn,equipment_id,a,b,quarter_hours=quarter_hours)

def _quarter_hours(a, b, observations):
    step = timedelta(minutes=15)
    slots = [dict(start=(a + i * step).replace(tzinfo=timezone.utc), defects=None)
             for i in range((b - a) // step)]
    for row in observations:
        slot = slots[(row["observed_at"] - a) // step]
        counts = slot["defects"] or {}
        key = row["defect_id"]
        counts[key] = counts.get(key, 0) + row["quantity"]
        slot["defects"] = counts
    return slots


def quality_metrics_in_tx(conn,equipment_id,a,b,*,tables=None,quarter_hours=False):
    if quarter_hours:
        if b - a > timedelta(days=1) or any(d.minute % 15 or d.second or d.microsecond for d in (a, b)):
            raise RuleError("expected_aligned_quarters_within_one_day")
    t=tables if tables is not None else reflected(conn,"equipment","quality_observations","machine_intervals","source_heads","schedules","source_versions","ingestion_attempts","ingestion_runs")
    if not conn.execute(select(t["equipment"].c.id).where(t["equipment"].c.id==equipment_id)).first():
        raise RuleError("unknown_equipment")
    q,m,s=t["quality_observations"],t["machine_intervals"],t["schedules"]
    obs=list(conn.execute(active_facts(t,"quality").where(q.c.equipment_id==equipment_id,q.c.observed_at>=a,q.c.observed_at<b)).mappings())
    states=list(conn.execute(active_facts(t,"states").where(m.c.equipment_id==equipment_id,m.c.starts_at<b,m.c.ends_at>a).order_by(m.c.starts_at)).mappings())
    due=list(conn.execute(select(s).where(s.c.equipment_id==equipment_id,s.c.kind=="VI",s.c.starts_at<b,s.c.ends_at>a).order_by(s.c.starts_at)).mappings())
    counts=defaultdict(int)
    for row in obs:
        counts[row["defect_id"]]+=row["quantity"]
    qids=sorted({x["source_id"] for x in obs})
    sids=sorted({x["source_id"] for x in states})
    # No inferred inspection from absent rows; require evidence of covered schedule and a valid source.
    complete_schedule=bool(due) and all(x["starts_at"]>=a and x["ends_at"]<=b for x in due)
    complete_schedule=complete_schedule and all(x["ends_at"]<=y["starts_at"] for x,y in zip(due,due[1:]))
    # In synthetic contract, each slot needs a distinct recorded inspection; missing slots are unknown, not failed inspections.
    observed=sum(any(slot["starts_at"]<=row["observed_at"]<slot["ends_at"] for row in obs) for slot in due)
    qbad=any(source_is_rejected(conn,x,tables=t) for x in qids)
    compliance=rounded(pct(observed,len(due))) if complete_schedule and qids and not qbad and observed==len(due) else None
    details = {"intervals": _quarter_hours(a, b, [] if qbad else obs)} if quarter_hours else {}
    cursor=a
    operating=Decimal(0)
    planned=Decimal(0)
    failure_time=Decimal(0)
    failures=0
    previous=None
    covered=bool(states)
    for row in states:
        left,right=max(a,row["starts_at"]),min(b,row["ends_at"])
        if left!=cursor or row["state"] not in {"RUN","STOP","FAIL"}:
            covered=False
        cursor=right
        state=row["state"]
        if state=="RUN":
            operating+=seconds(left,right)
        elif state=="STOP":
            planned+=seconds(left,right)
        elif state=="FAIL":
            failure_time+=seconds(left,right)
            if row["starts_at"]>=a and previous!="FAIL":
                # At the left boundary, require known predecessor to distinguish a carried-over failure.
                if left==a:
                    prior=conn.execute(active_facts(t,"states").where(m.c.equipment_id==equipment_id,m.c.ends_at==a).order_by(m.c.starts_at.desc()).limit(1)).mappings().first()
                    if prior and prior["state"] in {"RUN","STOP"}:
                        failures+=1
                    elif not prior or prior["state"]!="FAIL":
                        covered=False
                else:
                    failures+=1
        previous=state
    covered=covered and cursor==b and not any(source_is_rejected(conn,x,tables=t) for x in sids)
    return {"mode":"synthetic","definition":"synthetic-quality-mtbf-v1","equipment_id":equipment_id,
        "quality":{**details,"observations":len(obs) if qids and not qbad else None,"defect_quantities":dict(counts) if qids and not qbad else None,
            "scheduled_slots":len(due) if complete_schedule else None,"observed_slots":observed if complete_schedule and qids and not qbad else None,
            "compliance_percent":compliance,"reason":"observed_all_slots" if compliance is not None else "coverage_or_schedule_unverified",
            "source_ids":qids},
        "machine":{"coverage_complete":covered,"operating_hours":rounded(operating/3600) if covered else None,
            "planned_stop_hours":rounded(planned/3600) if covered else None,"failure_hours":rounded(failure_time/3600) if covered else None,
            "failure_events":failures if covered else None,"mtbf_hours":rounded(operating/3600/failures) if covered and failures and operating>0 else None,
            "reason":"incomplete_or_unknown_state" if not covered else "zero_failures_or_operating_time" if not failures or operating<=0 else "calculated",
            "source_ids":sids}}
