"""Historical drilldowns and comparison of measured, traceable action outcomes."""
from datetime import timedelta
import json
from collections import defaultdict
from sqlalchemy import select
from backend.intelligence.common import reflected,guard,window,rounded,pct,RuleError, begin_read
from backend.intelligence.kpis import load_reports
from backend.intelligence.targets import source_is_rejected
from backend.intelligence.forecast import forecast
from backend.intelligence.quality import quality_metrics_in_tx

def target_at(targets,a,b):
    found=[x for x in targets if x["effective_from"]<=a and (x["effective_to"] is None or x["effective_to"]>=b)]
    return found[0] if len(found)==1 else None

def analytics(engine,equipment_id,start,end,horizon,reduction,defect_id=None):
    guard(engine)
    a,b=window(start,end)
    if b-a>timedelta(days=366):
        raise RuleError("window_too_large")
    with engine.connect() as conn:
        begin_read(conn)
        t=reflected(conn,"equipment","defects","target_versions","waste_tags","waste_tag_channels",
            "source_versions","ingestion_runs","ingestion_attempts","waste_reports","source_heads",
            "quality_observations","machine_intervals","schedules")
        if not conn.execute(select(t["equipment"].c.id).where(t["equipment"].c.id==equipment_id)).first():
            raise RuleError("unknown_equipment")
        if defect_id is not None and not conn.execute(select(t["defects"].c.id).where(t["defects"].c.id==defect_id)).first():
            raise RuleError("unknown_defect")
        tar=t["target_versions"]
        metric="waste_percent" if defect_id is None else "defect_tag_percent"
        targets=list(conn.execute(select(tar).where(tar.c.equipment_id==equipment_id,tar.c.metric==metric,tar.c.defect_id==defect_id)).mappings())
        rows=load_reports(conn,equipment_id,a,b,tables=t)
        points=[]
        invalid={}
        channels_by_report=defaultdict(list)
        lineage_by_source={}
        tag,ch=t["waste_tags"],t["waste_tag_channels"]
        ids=[row["id"] for row in rows]
        for i in range(0,len(ids),500):
            for item in conn.execute(select(tag.c.report_id,tag.c.defect_id,ch.c.channel,ch.c.quantity).join(tag,ch.c.tag_id==tag.c.id).where(tag.c.report_id.in_(ids[i:i+500])).order_by(tag.c.report_id,tag.c.defect_id,ch.c.channel)).mappings():
                channels_by_report[item["report_id"]].append({k:item[k] for k in ("defect_id","channel","quantity")})
        v,r=t["source_versions"],t["ingestion_runs"]
        for row in rows:
            if row["starts_at"]<a or row["ends_at"]>b:
                continue
            sid=row["source_id"]
            if sid not in invalid:
                invalid[sid]=source_is_rejected(conn,sid,tables=t)
            n=row["waste"] if defect_id is None else row["tags"].get(defect_id) if row["tags_available"] else None
            d=row["production"]
            valid=not invalid[sid] and n is not None and n<=d and row["waste"]<=d and d>0
            target=target_at(targets,row["starts_at"],row["ends_at"])
            channels=channels_by_report[row["id"]]
            if sid not in lineage_by_source:
                lineage_by_source[sid]=conn.execute(select(v.c.revision,r.c.finished_at).join(r,r.c.id==v.c.run_id).where(v.c.id==sid)).mappings().one()
            lineage=lineage_by_source[sid]
            points.append(dict(starts_at=row["starts_at"],ends_at=row["ends_at"],rate=rounded(pct(n,d)) if valid else None,
                production=d,numerator=n,reported_rate=row["reported_rate"],source_id=sid,report_id=row["id"],
                target=target["threshold"] if target else None,target_id=target["id"] if target else None,
                revision=lineage["revision"],ingested_at=lineage["finished_at"],tags=row["tags"] if row["tags_available"] else None,
                channels=[dict(x) for x in channels] if row["tags_available"] else None,valid=valid))
        # A trailing partial/missing period must not masquerade as a current forecast.
        fpoints=points if points and points[-1]["ends_at"]==b else []
        try:
            projection=forecast(fpoints,horizon,reduction)
        except ValueError as exc:
            raise RuleError("invalid_forecast_parameters") from exc
        for row in projection["projection"]:
            target=target_at(targets,row["starts_at"],row["ends_at"])
            row["target"]=target["threshold"] if target else None
        # Calendar-month slices, retaining N/A for partial machine coverage.
        months=[]
        cursor=a
        while cursor<b:
            nxt=(cursor.replace(day=28,hour=0,minute=0,second=0,microsecond=0)+timedelta(days=4)).replace(day=1)
            stop=min(b,nxt)
            q=quality_metrics_in_tx(conn,equipment_id,cursor,stop,tables=t)
            months.append(dict(starts_at=cursor,ends_at=stop,**q))
            cursor=stop
        return dict(mode="synthetic",metric=metric,defect_id=defect_id,points=points,monthly=months,forecast=projection)

def action_outcomes(engine,equipment_id):
    guard(engine)
    with engine.connect() as conn:
        begin_read(conn)
        return action_outcomes_in_tx(conn, equipment_id)


def action_outcomes_in_tx(conn, equipment_id):
    """Reuse a scoped synthetic read transaction for team recommendations."""
    t=reflected(conn,"equipment","cases","case_context","action_verifications","corrective_actions","case_reviews","target_evaluations","waste_reports","source_heads")
    if not conn.execute(select(t["equipment"].c.id).where(t["equipment"].c.id==equipment_id)).first():
        raise RuleError("unknown_equipment")
    c,x,v,a,review,ev,w,h=(t[k] for k in ("cases","case_context","action_verifications","corrective_actions","case_reviews","target_evaluations","waste_reports","source_heads"))
    current = {}
    def is_current(source_id):
        if source_id not in current:
            present = conn.execute(select(h.c.source_id).where(h.c.source_id == source_id)).first()
            current[source_id] = bool(present) and not source_is_rejected(conn, source_id)
        return current[source_id]

    results=[]
    for row in conn.execute(select(v,a.c.effective_at,review.c.decision,review.c.reviewer,x.c.metric,x.c.defect_id,x.c.starts_at.label("case_start"),x.c.ends_at.label("case_end"),w.c.starts_at.label("post_start"),w.c.ends_at.label("post_end"),c.c.status.label("case_status"))
        .join(c,c.c.id==v.c.case_id).join(x,x.c.case_id==c.c.id).join(a,a.c.id==v.c.action_id).join(review,review.c.id==v.c.review_id).join(w,w.c.id==v.c.report_id)
        .where(c.c.equipment_id==equipment_id).order_by(v.c.created_at,v.c.id)).mappings():
        baseline=conn.execute(select(ev).where(ev.c.case_id==row["case_id"],ev.c.target_id==row["target_id"],ev.c.status=="breach",
            ev.c.starts_at==row["case_start"],ev.c.ends_at==row["case_end"]).order_by(ev.c.evaluated_at,ev.c.id).limit(1)).mappings().first()
        comparable=bool(baseline and baseline["value"] is not None and baseline["denominator"] and row["effective_at"] is not None
            and row["post_start"]>=row["effective_at"] and row["post_start"]>=row["case_end"]
            and row["post_end"]-row["post_start"]==row["case_end"]-row["case_start"])
        baseline_ids = json.loads(baseline["source_ids"] or "[]") if baseline else []
        baseline_current = bool(baseline_ids) and all(is_current(sid) for sid in baseline_ids)
        active = is_current(row["source_id"])
        results.append(dict(row,comparable=comparable,baseline_source_current=baseline_current,baseline_value=baseline["value"] if comparable else None,
            baseline_evaluation_id=baseline["id"] if baseline else None,baseline_source_ids=baseline["source_ids"] if baseline else None,
            change_pp=rounded(row["value"]-baseline["value"]) if comparable else None,post_source_current=active))
    recurrence=[dict(z) for z in conn.execute(select(c.c.id.label("case_id"),x.c.recurrence_of,x.c.metric,x.c.defect_id,x.c.starts_at,c.c.status)
        .join(x,x.c.case_id==c.c.id).where(c.c.equipment_id==equipment_id,x.c.recurrence_of.is_not(None)).order_by(x.c.starts_at)).mappings()]
    return {"mode":"synthetic","label":"Observed before/after association, not causal effectiveness","outcomes":results,"recurrences":recurrence}
