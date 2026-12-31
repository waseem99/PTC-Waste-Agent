"""Post-action evidence is resolved from active facts, never an arbitrary reference."""
import json
from sqlalchemy import select
from backend.intelligence.common import reflected,RuleError,pct,rounded
from backend.ingestion.runtime import active_facts
from backend.intelligence.targets import source_is_rejected

def evidence_candidates(conn,case,action):
    if not action or action["effective_at"] is None or case["target_id"] is None:
        return []
    t=reflected(conn,"waste_reports","waste_tags","source_heads","target_versions","case_context","target_evaluations")
    w,tag,tar=t["waste_reports"],t["waste_tags"],t["target_versions"]
    target=conn.execute(select(tar).where(tar.c.id==case["target_id"])).mappings().first()
    # Waste evidence cannot verify a state or sampled-quality intervention.
    if not target:
        return []
    ctx=t["case_context"]
    scope=conn.execute(select(ctx).where(ctx.c.case_id==case["id"])).mappings().first()
    if not scope or scope["starts_at"] is None or scope["ends_at"] is None or action["effective_at"]<scope["ends_at"]:
        return []
    ev=t["target_evaluations"]
    baseline=conn.execute(select(ev).where(ev.c.case_id==case["id"],ev.c.target_id==target["id"],ev.c.starts_at==scope["starts_at"],ev.c.ends_at==scope["ends_at"]).order_by(ev.c.evaluated_at.desc(),ev.c.id.desc()).limit(1)).mappings().first()
    if not baseline or baseline["status"]!="breach" or not baseline["denominator"]:
        return []
    ids=json.loads(baseline["source_ids"])
    h=t["source_heads"]
    if not ids or set(conn.execute(select(h.c.source_id).where(h.c.source_id.in_(ids))).scalars())!=set(ids) or any(source_is_rejected(conn,x) for x in ids):
        return []
    from backend.intelligence import operational
    if target["metric"] in operational.METRICS:
        return operational.followup(conn,case,action,target,scope,baseline)
    output=[]
    # First full report after action; never cherry-pick a later favorable outcome.
    for row in conn.execute(active_facts(t,"waste").where(w.c.equipment_id==case["equipment_id"],w.c.starts_at>=action["effective_at"]).order_by(w.c.starts_at).limit(1)).mappings():
        if row["ends_at"]-row["starts_at"]!=scope["ends_at"]-scope["starts_at"]:
            return []
        if row["production"]<=0 or row["waste"]>row["production"] or source_is_rejected(conn,row["source_id"]):
            continue
        n=row["waste"]
        if target["defect_id"] is not None:
            if not row["tags_available"]:
                continue
            n=conn.execute(select(tag.c.quantity).where(tag.c.report_id==row["id"],tag.c.defect_id==target["defect_id"])).scalar()
            if n is None:
                continue
        d=row["production"]
        if n>d:
            continue
        output.append(dict(report_id=row["id"],source_id=row["source_id"],target_id=target["id"],starts_at=row["starts_at"],ends_at=row["ends_at"],
            numerator=n,denominator=d,value=rounded(pct(n,d)),threshold=target["threshold"],passed=n*100<=target["threshold"]*d))
    return output

def resolve(conn,case,action,report_id):
    for row in evidence_candidates(conn,case,action):
        if row["report_id"]==report_id:
            return row
    raise RuleError("valid_post_action_report_required")
