"""Scoped read-only intelligence over versioned native evidence."""
from collections import defaultdict
from datetime import timedelta, datetime, timezone
from sqlalchemy import select,func
from backend.intelligence.common import begin_read,guard,reflected,window,RuleError
from backend.intelligence.cases import authorize
from backend.ingestion.native_operational import active,at,rate,TABLES
from backend.ingestion.stop_windows import stop_windows
from backend.ingestion.native_review import as_percent,fraction,RATE_VERSION
import json


def rows(conn,t,name,equipment_id,start,end,*,machine=False,overlap=False):
    table=t[name]
    a,b=(table.c.window_start,table.c.window_end) if machine else (table.c.starts_at,table.c.ends_at)
    condition = (table.c.starts_at < end, table.c.ends_at > start) if overlap else (a >= start, b <= end)
    q=select(table).select_from(active(table,t)).where(table.c.equipment_id==equipment_id,*condition)
    return [dict(r) for r in conn.execute(q.order_by(table.c.starts_at)).mappings()]


def bounds(engine,equipment_ids):
    guard(engine)
    result={}
    if not equipment_ids:
        return result
    with engine.connect() as conn:
        begin_read(conn)
        t=reflected(conn,*TABLES)
        for name in ("native_waste_reports","native_machine_intervals"):
            table=t[name]
            a,b=(table.c.window_start,table.c.window_end) if name=="native_machine_intervals" else (table.c.starts_at,table.c.ends_at)
            ids=sorted(equipment_ids)
            for i in range(0,len(ids),500):
                q=select(table.c.equipment_id,func.min(a),func.max(b)).select_from(active(table,t)).where(
                    table.c.equipment_id.in_(ids[i:i+500])).group_by(table.c.equipment_id)
                for eq,left,right in conn.execute(q):
                    old=result.get(eq,(left,right))
                    result[eq]=(min(old[0],left),max(old[1],right))
    return {eq:(at(a),at(b)) for eq,(a,b) in result.items()}


def complete(windows,a,b):
    cursor=a
    for left,right in sorted(windows):
        if left!=cursor:
            return False
        cursor=right
    return cursor==b


def tags_by_report(conn,t,reports):
    table=t["native_waste_tags"]
    groups=defaultdict(list)
    ids=[r["id"] for r in reports]
    for i in range(0,len(ids),500):
        q=select(table.c.id,table.c.report_id,table.c.module,table.c.label,table.c.quantity,table.c.rate).select_from(
            active(table,t)).where(table.c.report_id.in_(ids[i:i+500]))
        for row in conn.execute(q).mappings():
            groups[row["report_id"]].append(dict(row))
    return groups


def daily_waste(r,tags):
    ordered=sorted(tags,key=lambda x:(-x["quantity"],x["id"]))
    running=0
    pareto=[]
    for tag in ordered:
        running+=tag["quantity"]
        pareto.append(dict(tag_id=tag["id"],label=tag["label"],module=tag["module"],quantity=tag["quantity"],
            share_percent=as_percent(fraction(tag["quantity"],r["partial_waste"])),
            cumulative_percent=as_percent(fraction(running,r["partial_waste"])),
            reject_rate_percent=None if tag["rate"] is None else str(tag["rate"])))
    if running!=r["partial_waste"]:
        raise RuleError("native_tag_total_mismatch")
    return dict(report_id=r["id"],source_id=r["source_id"],unit=r["unit"],
        good_production=r["good_production"],whole_waste=r["whole_waste"],partial_waste=r["partial_waste"],
        whole_denominator=r["whole_denominator"],partial_denominator=r["partial_denominator"],
        whole_rate=None if r["whole_rate"] is None else str(r["whole_rate"]),
        partial_rate=None if r["partial_rate"] is None else str(r["partial_rate"]),
        partial_exceeds_whole=r["partial_waste"]>r["whole_waste"],pareto=pareto)


def daily_machine(intervals,a,b,*,review=False):
    intervals.sort(key=lambda r:r["starts_at"])
    cursor=a
    counts=defaultdict(int)
    shifts=defaultdict(lambda:defaultdict(int))
    covered=True
    episode = 0
    previous = None
    shift_stops = defaultdict(set)
    for r in intervals:
        if r["classification"] == "UNPLANNED" and previous != "UNPLANNED":
            episode += 1
        previous = r["classification"]
        covered=covered and r["starts_at"]==cursor and r["window_start"]==a and r["window_end"]==b and r["classification"]!="UNKNOWN"
        cursor=r["ends_at"]
        duration=r["duration_seconds"]
        counts[r["classification"]]+=duration
        for shift,seconds in json.loads(r["shift_slices"]).items():
            shifts[shift][r["classification"]+"_seconds"]+=seconds
            if review and seconds > 0 and previous == "UNPLANNED":
                shift_stops[shift].add(episode)
        shifts[str(r["start_shift"])]["interval_starts"]+=1
        shifts[str(r["start_shift"])]["process_failure_flags"]+=int(r["process_failure_flag"])
    elapsed=sum(counts.values())
    covered=covered and cursor==b and elapsed==(b-a).total_seconds()
    if review and covered:
        from backend.ingestion.partial_scope import mtbf_hours
        for key, values in shifts.items():
            count = len(shift_stops[key])
            values["candidate_updt_stops"] = count
            run = values.get("RUN_seconds", 0)
            values["candidate_mtbf_hours"] = mtbf_hours(run, count) if run else None
    return dict(coverage_complete=covered,interval_count=len(intervals),covered_seconds=elapsed,
        running_seconds=counts["RUN"] if covered else None,planned_stop_seconds=counts["PLANNED"] if covered else None,
        unplanned_stop_seconds=counts["UNPLANNED"] if covered else None,
        process_failure_flagged_intervals=sum(int(r["process_failure_flag"]) for r in intervals),
        mtbf_hours=None,mtbf_reason="failure_event_definition_required",
        shifts={k:dict(v) for k,v in shifts.items()} if covered else None,
        source_ids=sorted({r["source_id"] for r in intervals}))


def aggregate(days,has_complete_waste):
    rows=[x["waste"] for x in days if x["waste"] is not None]
    units={r["unit"] for r in rows}
    if not has_complete_waste or not rows:
        return None,"incomplete_waste_window"
    if len(units)!=1 or None in units:
        return None,"production_unit_unconfirmed"
    good=sum(r["good_production"] for r in rows)
    whole=sum(r["whole_waste"] for r in rows)
    partial=sum(r["partial_waste"] for r in rows)
    return dict(unit=next(iter(units)),good_production=good,whole_waste=whole,partial_waste=partial,
        whole_rate=rate(whole,good+whole,good),partial_rate=rate(partial,good+partial,good)),"complete_same_unit"


def evidence(engine,principal,equipment_id,start,end,*,model=False,partial_scope=None):
    authorize(principal,equipment_id,{"manager","operator","reviewer"})
    if partial_scope is not None and equipment_id not in partial_scope.equipment_ids:
        raise RuleError("forbidden")
    guard(engine)
    a,b=window(start,end)
    if b-a>timedelta(days=31 if model else 366):
        raise RuleError("window_too_large")
    with engine.connect() as conn:
        begin_read(conn)
        try:
            t=reflected(conn,*TABLES,"equipment")
            e=t["equipment"]
            if conn.execute(select(e.c.id).where(e.c.id==equipment_id)).scalar() is None:
                raise RuleError("unknown_equipment")
            waste=rows(conn,t,"native_waste_reports",equipment_id,a,b)
            review = partial_scope is not None and not model
            states=rows(conn,t,"native_machine_intervals",equipment_id,a,b,machine=True,overlap=review)
            # Keep partial-day states out of complete-day evidence and waste totals.
            machine=[r for r in states if r["window_start"] >= a and r["window_end"] <= b]
            groups=tags_by_report(conn,t,waste)
            days={}
            for r in waste:
                key=r["production_day"]
                if key in days:
                    raise RuleError("duplicate_native_day")
                days[key]=dict(production_day=key,start=at(r["starts_at"]),end=at(r["ends_at"]),
                    waste=daily_waste(r,groups[r["id"]]),machine=None)
            intervals=defaultdict(list)
            for r in machine:
                intervals[r["production_day"]].append(r)
            machine_windows=[]
            for key,rr in intervals.items():
                left,right=rr[0]["window_start"],rr[0]["window_end"]
                row=days.setdefault(key,dict(production_day=key,start=at(left),end=at(right),waste=None,machine=None))
                if (row["start"],row["end"])!=(at(left),at(right)):
                    raise RuleError("native_day_window_conflict")
                row["machine"]=daily_machine(rr,left,right,review=review)
                if row["machine"]["coverage_complete"]:
                    machine_windows.append((left,right))
            ordered=sorted(days.values(),key=lambda r:r["start"])
            wc=complete([(r["starts_at"],r["ends_at"]) for r in waste],a,b)
            mc=complete(machine_windows,a,b)
            total,reason=aggregate(ordered,wc)
            data=dict(mode="native-evidence-review",definition=RATE_VERSION,equipment_id=equipment_id,
                start=at(a),end=at(b),waste_window_complete=wc,machine_window_complete=mc,
                range_totals=total,range_totals_reason=reason,days=ordered,quality_events=None,
                forecast_status="historical_training_and_approval_required",target_status="native_targets_not_approved",
                recommendations=None)
            if partial_scope is not None:
                from backend.ingestion.partial_scope import candidate_mtbf, MTBF_DEFINITION, POLL_MINUTES
                data.update(mode="partial-scope-review",poll_minutes=POLL_MINUTES,
                    source_resolution="historical_daily",interval_feed_status="awaiting_source_format_validation",
                    mtbf_definition=MTBF_DEFINITION,action_status="draft_mapping_and_sme_approval_required")
                from backend.ingestion.mixed_feed_review import evidence_projection
                data.update(evidence_projection(partial_scope,equipment_id,a,b,ordered,datetime.now(timezone.utc),model=model))
                if not model:
                    data["stop_windows"] = stop_windows(
                        ((r["starts_at"], r["ends_at"], r["classification"]) for r in states), a, b)
                    data["stop_windows"]["source_ids"] = sorted({r["source_id"] for r in states})
                    data["library_review"]={"catalogue_codes":partial_scope.catalogue_count,
                        **partial_scope.library_counts.get(equipment_id,{"draft_actions":0,"matched_draft_tags":0,"mapping_pending":0}),
                        "active_actions":0,"eligible_defect_codes":len(partial_scope.eligible_action_codes),
                        "scope_mode":partial_scope.scope_mode,"configured_equipment_count":len(partial_scope.equipment_ids),
                        "expansion_pending_count":len(partial_scope.expansion_candidates)}
                if total is not None:
                    for name in ("whole_waste","whole_rate"):
                        total.pop(name,None)
                for row in ordered:
                    if row["waste"] is not None:
                        for name in ("whole_waste","whole_denominator","whole_rate","partial_exceeds_whole"):
                            row["waste"].pop(name,None)
                    if row["machine"] is not None:
                        row["machine"]["mtbf_reason"]="default_stop_classification_pending"
                        if not model:
                            left,right=intervals[row["production_day"]][0]["window_start"],intervals[row["production_day"]][0]["window_end"]
                            row["machine"].update(candidate_mtbf(intervals[row["production_day"]],left,right))
            if model:
                # Raw defect text, operator descriptions, comments and catalogue
                # definitions are never sent to the model-facing connector.
                for row in ordered:
                    if row["waste"] is not None:
                        row["waste"]["pareto"]=[{k:x[k] for k in ("tag_id","quantity","share_percent","cumulative_percent")}
                            for x in row["waste"]["pareto"][:10]]
                    if row["machine"] is not None:
                        row["machine"].pop("shifts",None)
            return data
        finally:
            conn.rollback()
