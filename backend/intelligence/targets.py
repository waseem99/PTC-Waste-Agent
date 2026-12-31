"""Effective-dated thresholds and atomic evaluation/case generation."""
from datetime import timedelta, timezone
from decimal import Decimal, InvalidOperation
from sqlalchemy import select, or_
from backend.intelligence.common import (reflected, write_tx, utc, window, rounded, pct, uid, digest,
    encoded, RuleError, DEFINITION)
from backend.intelligence.kpis import summarize
from backend.ingestion.runtime import source_is_rejected
from backend.intelligence.cases import authorize, audit, case_tables, create_case, by_key

from backend.intelligence import operational
from backend.intelligence.operational import review_sample as review_sample

METRICS = {"waste_percent","defect_tag_percent"} | operational.METRICS
MAX_COUNT = 9_223_372_036_854_775_807

def threshold_value(value):
    try:
        if isinstance(value,bool):
            raise ValueError()
        d = Decimal(str(value))
        if not d.is_finite() or d < 0 or d > 100 or d != rounded(d):
            raise ValueError()
        return d
    except (InvalidOperation,ValueError):
        raise RuleError("invalid_threshold") from None

def publish_target(engine, principal, equipment_id, metric, threshold, effective_from, effective_to=None, defect_id=None, *, critical=None):
    with write_tx(engine) as conn:
        return publish_target_in_tx(conn, principal, equipment_id, metric, threshold, effective_from, effective_to, defect_id,critical=critical)

def publish_target_in_tx(conn, principal, equipment_id, metric, threshold, effective_from, effective_to=None, defect_id=None, *, critical=None):
    actor = authorize(principal,equipment_id,{"manager"})
    if metric not in METRICS or (metric == "defect_tag_percent") != (defect_id is not None):
        raise RuleError("invalid_metric_scope")
    value = threshold_value(threshold)
    if metric in operational.METRICS:
        value,critical = operational.limits(metric,value,critical)
        operational.training(conn)
    elif critical is not None:
        raise RuleError("invalid_metric_scope")
    start = utc(effective_from)
    end = utc(effective_to) if effective_to is not None else None
    if end is not None and end <= start:
        raise RuleError("invalid_effective_window")
    t = reflected(conn,"target_versions","equipment","defects","audit_events")
    target = t["target_versions"]
    if not conn.execute(select(t["equipment"].c.id).where(t["equipment"].c.id == equipment_id)).first():
        raise RuleError("unknown_equipment")
    if defect_id is not None and not conn.execute(select(t["defects"].c.id).where(t["defects"].c.id == defect_id)).first():
        raise RuleError("unknown_defect")
    existing = list(conn.execute(select(target).where(target.c.equipment_id == equipment_id,
        target.c.metric == metric,target.c.defect_id == defect_id).order_by(target.c.version)).mappings())
    # Explicitly bounded versions. An open predecessor may be ended only by a strictly later successor.
    last = existing[-1] if existing else None
    if last and start <= last["effective_from"]:
        raise RuleError("target_versions_must_advance")
    for old in existing:
        if old["effective_to"] is None or old["effective_to"] > start:
            if old["id"] != last["id"] or old["effective_to"] is not None:
                raise RuleError("overlapping_target")
            conn.execute(target.update().where(target.c.id == old["id"]).values(effective_to=start))
    target_id = uid()
    version = 1 if last is None else last["version"] + 1
    conn.execute(target.insert().values(id=target_id,equipment_id=equipment_id,defect_id=defect_id,
        metric=metric,version=version,threshold=value,effective_from=start,effective_to=end))
    if critical is not None:
        operational.store(conn,equipment_id,actor,"critical_limit",target_id,{"critical":str(critical)})
    audit(conn,t,None,actor,"target_published",dict(target_id=target_id,version=version,threshold=str(value),
        effective_from=start,effective_to=end,predecessor=None if last is None else last["id"]))
    return target_id


def decision(summary,target,start,end,clock,max_age,conn):
    raw = summary["raw_reports"]
    denominator = summary["production"]
    numerator = summary["waste"]
    if target["metric"] == "defect_tag_percent":
        defect = target["defect_id"]
        if not summary["tags_complete"] or any(defect not in r["tags"] for r in raw):
            numerator = None
        else:
            numerator = sum(r["tags"][defect] for r in raw)
    reason = None
    if end > clock:
        reason = "window_not_ended"
    elif clock-end > max_age:
        reason = "stale_window"
    elif not summary["complete"]:
        reason = "incomplete_window"
    elif any(source_is_rejected(conn,s) for s in summary["source_ids"]):
        reason = "latest_source_rejected"
    elif not summary["valid_counts"] or summary["zero_window"] or not denominator:
        reason = "invalid_denominator_or_counts"
    elif numerator is None:
        reason = "missing_defect_counts"
    elif numerator > denominator or numerator > MAX_COUNT or denominator > MAX_COUNT:
        reason = "unvalidated_count_range"
    if reason:
        return "suppressed",reason,None,None,None,None
    value = pct(numerator,denominator)
    # Compare exact counts, not the displayed rounded percentage.
    exceeds = Decimal(numerator)*100 > target["threshold"]*Decimal(denominator)
    severity = None if not exceeds else ("high" if value-target["threshold"] >= Decimal(5) else "warning")
    return ("breach" if exceeds else "within_target"),"evaluated",severity,rounded(value),numerator,denominator

def evaluate_window(engine, principal, equipment_id, start, end, *, as_of, max_age):
    actor = authorize(principal,equipment_id,{"manager","system"})
    a,b = window(start,end)
    clock = utc(as_of)
    if not isinstance(max_age,timedelta) or max_age <= timedelta(0):
        raise RuleError("invalid_max_age")
    with write_tx(engine) as conn:
        return evaluate_locked(conn,actor,equipment_id,a,b,clock,max_age)


def evaluate_locked(conn,actor,equipment_id,a,b,clock,max_age):
    """Caller owns the authorized write transaction and normalized UTC bounds."""
    t = case_tables(conn)
    targets = reflected(conn,"target_versions")["target_versions"]
    selected = list(conn.execute(select(targets).where(targets.c.equipment_id == equipment_id,
        targets.c.effective_from <= a,or_(targets.c.effective_to.is_(None),targets.c.effective_to >= b))).mappings())
    waste_summary = None
    output = []
    ev = t["target_evaluations"]
    for target in selected:
        special=target["metric"] in operational.METRICS
        if special:
            ids,result=operational.measurement(conn,target,a,b,clock,max_age)
            summary=dict(source_ids=ids,report_ids=[],raw_reports=[])
        else:
            if waste_summary is None:
                waste_summary = summarize(conn,equipment_id,a,b)
            summary=waste_summary
            result=decision(summary,target,a,b,clock,max_age,conn)
        status,reason,severity,value,num,den=result
        key = "breach:" + digest([equipment_id,target["metric"],target["defect_id"],a,b])
        fingerprint = digest([target["id"],a,b,status,reason,severity,summary["source_ids"],summary["report_ids"],value,num,den])
        old = conn.execute(select(ev).where(ev.c.fingerprint == fingerprint)).mappings().first()
        if old:
            output.append(dict(old))
            continue
        case = by_key(conn,t,key)
        case_id = None if case is None else case["id"]
        if status == "breach":
            case_id,created = create_case(conn,t,equipment_id=equipment_id,key=key,actor=actor,origin="automatic",
                summary="Synthetic threshold breach",target_id=target["id"],metric=target["metric"],
                defect_id=target["defect_id"],start=a,end=b,severity=severity)
            if special and created:
                audit(conn,t,case_id,actor,"specialist_alert",dict(metric=target["metric"],severity=severity,
                    sources=summary["source_ids"], **operational.specialist(target["metric"])))
        evaluation_id = uid()
        row = dict(id=evaluation_id,fingerprint=fingerprint,target_id=target["id"],case_id=case_id,
            starts_at=a,ends_at=b,evaluated_at=clock,status=status,reason=reason,severity=severity,value=value,
            numerator=num,denominator=den,source_ids=encoded(summary["source_ids"]),report_ids=encoded(summary["report_ids"]))
        conn.execute(ev.insert().values(**row))
        if case_id:
            # Immutable report-level snapshots supplement the aggregate evaluation record.
            if status in {"breach","within_target"}:
                snap,links = t["metric_snapshots"],t["case_evidence"]
                for report in summary["raw_reports"]:
                    metric = target["metric"] if target["defect_id"] is None else target["metric"]+":"+target["defect_id"]
                    n = report["waste"] if target["defect_id"] is None else report["tags"][target["defect_id"]]
                    d = report["production"]
                    if n > d:
                        continue
                    sid = digest([report["source_id"],equipment_id,metric,DEFINITION,report["starts_at"],report["ends_at"]])
                    if not conn.execute(select(snap.c.id).where(snap.c.id == sid)).first():
                        conn.execute(snap.insert().values(id=sid,source_id=report["source_id"],equipment_id=equipment_id,
                            metric=metric,definition_version=DEFINITION,starts_at=report["starts_at"],ends_at=report["ends_at"],
                            numerator=n,denominator=d,value=rounded(pct(n,d))))
                    if not conn.execute(select(links.c.id).where(links.c.case_id == case_id,links.c.snapshot_id == sid,links.c.kind == "target_evaluation")).first():
                        conn.execute(links.insert().values(id=uid(),case_id=case_id,snapshot_id=sid,kind="target_evaluation"))
            audit(conn,t,case_id,actor,"target_evaluated",dict(evaluation_id=evaluation_id,status=status,reason=reason,severity=severity))
        output.append(row)
    return output

def scan_report_windows(engine, principal, equipment_id, *, as_of,max_age):
    # Explicit full scan. The bound observer reuses the per-window calculation.
    from backend.intelligence.common import guard
    from backend.ingestion.runtime import active_facts
    guard(engine)
    authorize(principal,equipment_id,{"manager","system"})
    with engine.connect() as conn:
        t = reflected(conn,"waste_reports","source_heads")
        w = t["waste_reports"]
        windows = [(r["starts_at"],r["ends_at"]) for r in conn.execute(active_facts(t,"waste").where(w.c.equipment_id == equipment_id).order_by(w.c.starts_at)).mappings()]
    result = []
    for a,b in windows:
        result.extend(evaluate_window(engine,principal,equipment_id,a.replace(tzinfo=timezone.utc),b.replace(tzinfo=timezone.utc),as_of=as_of,max_age=max_age))
    return result


def review_signals(machine, windows, warning, critical, stop_warning, stop_critical):
    """Use the main threshold rules on generated, closed intake windows without writes."""
    rules = {
        operational.STOP: operational.limits(operational.STOP,stop_warning,stop_critical),
        operational.QUALITY: operational.limits(operational.QUALITY,warning,critical),
    }
    rows = []
    notices = {}
    for w in windows:
        q=w["quality"]
        tests=[]
        for metric,(lo,hi) in rules.items():
            n,d=((w["stop"]["stops"],1) if metric==operational.STOP else
                 (q["defects"],q["sample"]) if q else (None,None))
            test=operational.classify(metric,n,d,lo,hi)
            test.update(metric=metric, numerator=n,denominator=d,warning=lo,critical=hi)
            tests.append(test)
            if test["status"]=="breach":
                key=digest([machine,w["start"],w["end"],metric])
                lead=operational.specialist(metric)
                if metric==operational.QUALITY and q:
                    category="A" if q["a"]>q["b"] else "B" if q["b"]>q["a"] else "A and B"
                    lead["action"]=f"Review category {category} first. Reconcile {n} affected units out of {d} inspected with the quality log."
                elif metric==operational.STOP and w["stop"].get("left_unplanned"):
                    lead["hypothesis"]="The window opened in an unplanned stop. Check the preceding state before counting a new event."
                notices[key]=dict(**test,key=key,start=w["start"],end=w["end"],**lead)
        rows.append(dict(**w,checks=tests))
    for alert in notices.values():
        idx=next(i for i,w in enumerate(rows) if w["start"]==alert["start"])
        later=rows[idx+1:idx+3]
        compare=[t for w in later for t in w["checks"] if t["metric"]==alert["metric"]]
        if len(compare)!=2 or any(t["status"]=="suppressed" for t in compare):
            result="Awaiting evidence"
        elif any(t["status"]=="breach" for t in compare):
            result="Reinvestigate"
        else:
            result="Independent review required"
        alert.update(followup=result,after=[t["value"] for t in compare])
    return dict(windows=rows,notifications=sorted(notices.values(),key=lambda n:(n["severity"]!="critical",n["start"])))
