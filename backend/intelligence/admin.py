"""Synthetic versioned administration; publish atomically and preserve existing facts."""
import json
from datetime import datetime
from sqlalchemy import select,func
from backend.intelligence.common import reflected,guard,write_tx,uid,timestamp,encoded,RuleError,identifier,utc
from backend.intelligence.cases import authorize,audit
from backend.intelligence.targets import METRICS, publish_target_in_tx,threshold_value
from backend.intelligence import operational
from backend.agents.library import DEMO_STEPS,graph
from backend.ingestion.adapters import Mapping

KINDS={"target","defect","mapping","procedure","schedule"}
def dt(value):
    try:
        return datetime.fromisoformat(value.replace("Z","+00:00"))
    except (ValueError,AttributeError,TypeError):
        raise RuleError("invalid_datetime") from None

def known(conn,table,code):
    t=reflected(conn,table)[table]
    row=conn.execute(select(t).where(t.c.id==code)).mappings().first()
    if not row:
        raise RuleError("unknown_"+table.rstrip("s"))
    return row

def clean(kind,payload):
    if kind not in KINDS or not isinstance(payload,dict):
        raise RuleError("invalid_configuration")
    try:
        if kind=="target":
            metric=payload["metric"]
            defect=payload.get("defect_id")
            if metric not in METRICS or (metric=="defect_tag_percent")!=(defect is not None):
                raise RuleError("invalid_metric_scope")
            extra={}
            if metric in operational.METRICS:
                _,high=operational.limits(metric,payload["threshold"],payload.get("critical"))
                extra["critical"]=str(high)
            start=dt(payload["effective_from"])
            end=dt(payload["effective_to"]) if payload.get("effective_to") else None
            if end and utc(end)<=utc(start):
                raise RuleError("invalid_effective_window")
            return metric+":"+(defect or "*"),dict(**extra,metric=metric,defect_id=defect,threshold=str(threshold_value(payload["threshold"])),effective_from=start.isoformat(),effective_to=end.isoformat() if end else None)
        if kind=="defect":
            code=identifier(payload["code"],64)
            if not code.startswith("DEMO-"):
                raise RuleError("synthetic_defect_code_required")
            return code,dict(code=code,name=identifier(payload["name"],128))
        if kind=="mapping":
            source,category=payload["source_kind"],payload["category"]
            if source not in {"quality","waste","states"} or category not in {"equipment","defect","state"} or (category=="state" and source!="states") or (category=="defect" and source=="states"):
                raise RuleError("invalid_mapping_kind")
            external=identifier(payload["external_code"])
            if not external.startswith("DEMO-"):
                raise RuleError("synthetic_external_code_required")
            return source+":"+category+":"+external,dict(source_kind=source,category=category,external_code=external,canonical_id=identifier(payload["canonical_id"],64))
        if kind=="schedule":
            a,b=dt(payload["start"]),dt(payload["end"])
            if utc(b)<=utc(a):
                raise RuleError("invalid_effective_window")
            return a.isoformat(),dict(start=a.isoformat(),end=b.isoformat())
        # Only fixed synthetic evidence-documentation prompts may be published; admins edit branching.
        defect=identifier(payload["defect_id"],64)
        edges=payload.get("edges",{})
        if not isinstance(edges,dict) or any(k not in DEMO_STEPS or DEMO_STEPS[k]["kind"]!="question" for k in edges):
            raise RuleError("invalid_procedure")
        result={}
        for key,node in DEMO_STEPS.items():
            if node["kind"]=="question":
                choices=edges.get(key,{})
                if not isinstance(choices,dict) or any(c not in node["choices"] or nxt not in DEMO_STEPS for c,nxt in choices.items()):
                    raise RuleError("invalid_procedure")
                result[key]={c:choices.get(c,v["next"]) for c,v in node["choices"].items()}
        return defect,dict(defect_id=defect,title=identifier(payload["title"],256),edges=result)
    except (KeyError,TypeError,AttributeError):
        raise RuleError("invalid_configuration") from None

def draft(engine,principal,equipment_id,kind,payload):
    actor=authorize(principal,equipment_id,{"manager"})
    key,payload=clean(kind,payload)
    with write_tx(engine) as conn:
        known(conn,"equipment",equipment_id)
        t=reflected(conn,"configuration_versions","audit_events")
        c=t["configuration_versions"]
        version=(conn.execute(select(func.max(c.c.version)).where(c.c.equipment_id==equipment_id,c.c.kind==kind,c.c.config_key==key)).scalar() or 0)+1
        row=dict(id=uid(),equipment_id=equipment_id,kind=kind,config_key=key,version=version,status="draft",payload=encoded(payload),actor=actor,created_at=timestamp())
        conn.execute(c.insert().values(**row))
        audit(conn,t,None,actor,"configuration_drafted",{"id":row["id"],"kind":kind,"version":version,"equipment_id":equipment_id})
        return row["id"]

def publish(engine,principal,equipment_id,config_id):
    actor=authorize(principal,equipment_id,{"manager"})
    with write_tx(engine) as conn:
        t=reflected(conn,"configuration_versions","audit_events","defects","procedure_versions","procedure_steps","schedules")
        c=t["configuration_versions"]
        row=conn.execute(select(c).where(c.c.id==config_id,c.c.equipment_id==equipment_id)).mappings().first()
        if not row:
            raise RuleError("unknown_configuration")
        if row["status"]=="published":
            return config_id
        newer=conn.execute(select(c.c.id).where(c.c.equipment_id==equipment_id,c.c.kind==row["kind"],c.c.config_key==row["config_key"],c.c.version>row["version"],c.c.status=="published")).first()
        if newer or row["status"]!="draft":
            raise RuleError("stale_configuration")
        kind=row["kind"]
        _,payload=clean(kind,json.loads(row["payload"]))
        if kind=="target":
            publish_target_in_tx(conn,principal,equipment_id,payload["metric"],payload["threshold"],dt(payload["effective_from"]),dt(payload["effective_to"]) if payload["effective_to"] else None,payload["defect_id"],critical=payload.get("critical"))
        elif kind=="defect":
            d=t["defects"]
            if conn.execute(select(d.c.id).where(d.c.id==payload["code"])).first():
                conn.execute(d.update().where(d.c.id==payload["code"]).values(name=payload["name"]))
            else:
                conn.execute(d.insert().values(id=payload["code"],code=payload["code"],name=payload["name"]))
        elif kind=="mapping":
            category=payload["category"]
            if category=="equipment" and payload["canonical_id"]!=equipment_id:
                raise RuleError("forbidden")
            if category in {"equipment","defect"}:
                known(conn,"equipment" if category=="equipment" else "defects",payload["canonical_id"])
            elif payload["canonical_id"] not in {"RUN","STOP","FAIL","UNKNOWN"}:
                raise RuleError("invalid_state")
            # Adapter maps are source-global; refuse conflicting ownership instead of silently choosing.
            if conn.execute(select(c.c.id).where(c.c.kind=="mapping",c.c.config_key==row["config_key"],c.c.equipment_id!=equipment_id,c.c.status=="published")).first():
                raise RuleError("mapping_scope_conflict")
        elif kind=="schedule":
            s=t["schedules"]
            a,b=utc(dt(payload["start"])),utc(dt(payload["end"]))
            if conn.execute(select(s.c.id).where(s.c.equipment_id==equipment_id,s.c.kind=="VI",s.c.starts_at<b,s.c.ends_at>a)).first():
                raise RuleError("overlapping_schedule")
            conn.execute(s.insert().values(id=uid(),equipment_id=equipment_id,starts_at=a,ends_at=b,kind="VI"))
        else:
            defect=payload["defect_id"]
            known(conn,"defects",defect)
            p,s=t["procedure_versions"],t["procedure_steps"]
            version=(conn.execute(select(func.max(p.c.version)).where(p.c.equipment_id==equipment_id,p.c.defect_id==defect)).scalar() or 0)+1
            pid=uid()
            conn.execute(p.insert().values(id=pid,equipment_id=equipment_id,defect_id=defect,version=version,status="synthetic_approved",title=payload["title"]))
            for key,node in DEMO_STEPS.items():
                data={k:v for k,v in node.items() if k!="text"}
                if node["kind"]=="question":
                    data["choices"]={choice:dict(opt,next=payload["edges"][key][choice]) for choice,opt in node["choices"].items()}
                conn.execute(s.insert().values(id=uid(),procedure_id=pid,step_key=key,instruction=node["text"],branch_json=encoded(data)))
            graph(conn,pid,equipment_id,defect)
        conn.execute(c.update().where(c.c.id==config_id).values(status="published",published_at=timestamp()))
        audit(conn,t,None,actor,"configuration_published",{"id":config_id,"kind":kind,"version":row["version"],"equipment_id":equipment_id})
        return config_id

def listing(engine,principal,equipment_id):
    guard(engine)
    authorize(principal,equipment_id,{"manager","operator","reviewer"})
    with engine.connect() as conn:
        known(conn,"equipment",equipment_id)
        t=reflected(conn,"configuration_versions","defects","target_versions","procedure_versions","schedules")
        c=t["configuration_versions"]
        out={}
        out["versions"]=[dict(x,payload=json.loads(x["payload"])) for x in conn.execute(select(c).where(c.c.equipment_id==equipment_id,c.c.kind.in_(sorted(KINDS))).order_by(c.c.created_at.desc())).mappings()]
        out["defects"]=[dict(x) for x in conn.execute(select(t["defects"]).order_by(t["defects"].c.code)).mappings()]
        for key,table in (("targets","target_versions"),("procedures","procedure_versions"),("schedules","schedules")):
            x=t[table]
            out[key]=[dict(row) for row in conn.execute(select(x).where(x.c.equipment_id==equipment_id)).mappings()]
        for row in out["targets"]:
            if row["metric"] in operational.METRICS:
                cfg=operational.load(conn,equipment_id,"critical_limit",row["id"])
                row["critical"]=cfg["critical"] if cfg else None
        return out

def published_mapping(conn,source):
    c=reflected(conn,"configuration_versions")["configuration_versions"]
    rows=conn.execute(select(c).where(c.c.kind=="mapping",c.c.status=="published").order_by(c.c.version.desc())).mappings()
    m=Mapping()
    seen=set()
    for row in rows:
        p=json.loads(row["payload"])
        if p["source_kind"]!=source or row["config_key"] in seen:
            continue
        seen.add(row["config_key"])
        category=p["category"]
        canonical=p["canonical_id"]
        if category!="state":
            canonical=known(conn,"equipment" if category=="equipment" else "defects",canonical)["code"]
        getattr(m,{"equipment":"equipment","defect":"defects","state":"states"}[category])[p["external_code"]]=canonical
    return m
