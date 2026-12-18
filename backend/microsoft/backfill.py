"""Approved historical staging imports with independent per-item control totals."""
from hashlib import sha256
import json
import os
from pathlib import Path
from sqlalchemy import select
import httpx
from backend.microsoft.orchestrator import readers,private_manifests
from backend.microsoft.graph import GraphError,stamp,managed_identity_token
from backend.microsoft.pipeline import sync
from backend.intelligence.common import window,digest,guard,begin_read
from backend.ingestion.runtime import tables,head_for,FACTS
from backend.intelligence.targets import source_is_rejected

KINDS={"quality","waste","states"}
FIELDS={"quality":{"records","quantity"},"waste":{"records","production","waste"},"states":{"records","duration_seconds"}}

def validate_plan(selected,plan):
    if not isinstance(plan,dict) or set(plan)!={"start","end","equipment_ids","controls"}:
        raise GraphError("invalid_history_plan")
    a,b=window(stamp(plan["start"]),stamp(plan["end"]))
    if a.day!=1 or b.day!=1 or any((a.hour,a.minute,a.second,a.microsecond,b.hour,b.minute,b.second,b.microsecond)) or (b.year-a.year)*12+b.month-a.month!=5:
        raise GraphError("five_calendar_months_required")
    equipment=plan["equipment_ids"]
    if not isinstance(equipment,list) or not 1<=len(equipment)<=100 or not all(isinstance(x,str) and 0<len(x)<=64 for x in equipment) or len(set(equipment))!=len(equipment):
        raise GraphError("invalid_history_equipment")
    controls=plan["controls"]
    if not isinstance(controls,dict) or set(controls)!={r.source.alias for r in selected}:
        raise GraphError("missing_history_controls")
    windows={(eq,kind):[] for eq in equipment for kind in KINDS}
    jobs=[]
    for reader in selected:
        expected=controls[reader.source.alias]
        if not isinstance(expected,dict) or set(expected)!=set(reader.source.items):
            raise GraphError("missing_history_item_controls")
        for item,spec in reader.source.items.items():
            x,y=window(stamp(spec["start"]),stamp(spec["end"]))
            kind=spec["kind"]
            per=expected[item]
            if x<a or y>b or not isinstance(per,dict) or not per or not set(per)<=set(equipment):
                raise GraphError("invalid_history_window_or_equipment")
            for eq,values in per.items():
                if not isinstance(values,dict) or set(values)!=FIELDS[kind] or any(type(n) is not int or not 0<=n<=2**63-1 for n in values.values()) or values["records"]==0:
                    raise GraphError("invalid_history_control_totals")
                windows[eq,kind].append((x,y))
            jobs.append((reader,item,spec,per))
    for ranges in windows.values():
        cursor=a
        for x,y in sorted(ranges):
            if x!=cursor:
                raise GraphError("history_manifest_gap_or_overlap")
            cursor=y
        if cursor!=b:
            raise GraphError("history_manifest_gap_or_overlap")
    return (stamp(plan["start"]),stamp(plan["end"])),jobs

def reconcile(engine,jobs):
    guard(engine)
    matched=0
    mismatched=0
    unknown_quality_coverage=0
    with engine.connect() as conn:
        begin_read(conn)
        t=tables(conn)
        for reader,item,spec,expected in jobs:
            kind=spec["kind"]
            key="graph:"+digest([reader.source.drive_id,item])
            head=head_for(conn,t,kind,key)
            actual={}
            valid=bool(head)
            if head:
                valid=not source_is_rejected(conn,head["id"])
                fact=t[FACTS[kind]]
                rows=conn.execute(select(fact).where(fact.c.source_id==head["id"])).mappings()
                ranges={}
                for row in rows:
                    eq=row["equipment_id"]
                    sums=actual.setdefault(eq,{k:0 for k in FIELDS[kind]})
                    sums["records"]+=1
                    if kind=="quality":
                        sums["quantity"]+=row["quantity"]
                    else:
                        ranges.setdefault(eq,[]).append((row["starts_at"],row["ends_at"]))
                        if kind=="waste":
                            sums["production"]+=row["production"]
                            sums["waste"]+=row["waste"]
                        else:
                            delta=row["ends_at"]-row["starts_at"]
                            if delta.microseconds:
                                valid=False
                            sums["duration_seconds"]+=int(delta.total_seconds())
                if kind!="quality":
                    a,b=window(stamp(spec["start"]),stamp(spec["end"]))
                    for periods in ranges.values():
                        cursor=a
                        for x,y in sorted(periods):
                            valid=valid and x==cursor
                            cursor=y
                        valid=valid and cursor==b
            if valid and actual==expected:
                matched+=1
                if kind=="quality":
                    unknown_quality_coverage+=1
            else:
                mismatched+=1
    return {"matched_items":matched,"mismatched_items":mismatched,"quality_items_observation_coverage_unverified":unknown_quality_coverage,
            "business_coverage_approved":False}

def run(engine,client,token,manifests,plan,**options):
    guard(engine)
    selected=readers(client,token,manifests,**options)
    period,jobs=validate_plan(selected,plan)
    failed=0
    for reader in selected:
        try:
            if sync(engine,reader,backfill=period)["status"]!="success":
                failed+=1
        except Exception:
            failed+=1
    totals=reconcile(engine,jobs)
    return dict(totals,status="matched_controls" if not failed and not totals["mismatched_items"] else "blocked",
        sources=len(selected),failed_sources=failed,scheduled_poll_advanced=False)

def load_plan():
    try:
        path=Path(os.environ["PRIVATE_DEV_BACKFILL_PLAN"])
        if not path.is_absolute() or path.resolve().is_relative_to(Path.cwd().resolve()):
            raise ValueError()
        with path.open("rb") as handle:
            raw=handle.read(500001)
        if len(raw)>500000 or sha256(raw).hexdigest()!=os.environ["PRIVATE_DEV_BACKFILL_SHA256"]:
            raise ValueError()
        return json.loads(raw)
    except (KeyError,ValueError,OSError):
        raise RuntimeError("Historical plan blocked") from None

def private_backfill():
    from backend.microsoft.activation import load,engine
    from backend.microsoft.orchestrator import silence_transport_logs
    data,_,_,_,_=load("ingest")
    if os.getenv("CONNECTOR_MODE")!="disabled" or os.getenv("PRIVATE_DEV_BACKFILL_ENABLED")!="1":
        raise RuntimeError("Historical import requires disabled scheduled polling and explicit approval")
    manifests,plan=private_manifests(),load_plan()
    silence_transport_logs()
    with httpx.Client(timeout=httpx.Timeout(20,connect=5),trust_env=False,follow_redirects=False) as client:
        validate_plan(readers(client,lambda:"not_requested",manifests),plan)
        token=managed_identity_token(data["sql"]["managed_identity_client_id"])
        db=engine("ingest")
        try:
            return run(db,client,token,manifests,plan)
        finally:
            db.dispose()

if __name__=="__main__":
    try:
        result=private_backfill()
    except Exception:
        result={"status":"blocked","reason":"historical_import_or_validation_failed"}
    print(json.dumps(result))
    if result["status"]!="matched_controls":
        raise SystemExit(1)
