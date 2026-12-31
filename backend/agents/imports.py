"""Synthetic-only structured import; no arbitrary operational instructions or file fetching."""
import json
from sqlalchemy import select,func
from backend.intelligence.common import reflected,write_tx,guard,uid,timestamp,encoded,digest,RuleError,identifier
from backend.intelligence.cases import authorize,audit
from backend.intelligence.admin import clean,known
from backend.agents.library import DEMO_STEPS,graph

def normalize(payload):
    if not isinstance(payload,dict) or set(payload)!={"schema_version","source_ref","defect_id","title","edges"} or payload["schema_version"]!=1:
        raise RuleError("invalid_library_manifest")
    ref=identifier(payload["source_ref"],128)
    if not ref.startswith("DEMO-"):
        raise RuleError("synthetic_source_ref_required")
    _,cleaned=clean("procedure",{k:payload[k] for k in ("defect_id","title","edges")})
    # Validate graph before independent review, including unreachable nodes and cycles.
    seen=set()
    visiting=set()
    def walk(key):
        if key in visiting or key not in DEMO_STEPS:
            raise RuleError("invalid_procedure")
        if key in seen:
            return
        visiting.add(key)
        for nxt in cleaned["edges"].get(key,{}).values():
            walk(nxt)
        visiting.remove(key)
        seen.add(key)
    walk("review_evidence")
    if seen!=set(DEMO_STEPS):
        raise RuleError("invalid_procedure")
    return dict(cleaned,source_ref=ref,schema_version=1)

def submit(engine,principal,equipment,payload):
    actor=authorize(principal,equipment,{"manager"})
    manifest=normalize(payload)
    fingerprint=digest(manifest)
    with write_tx(engine) as conn:
        known(conn,"equipment",equipment)
        known(conn,"defects",manifest["defect_id"])
        t=reflected(conn,"library_imports","audit_events")
        tab=t["library_imports"]
        prior=conn.execute(select(tab).where(tab.c.equipment_id==equipment,tab.c.defect_id==manifest["defect_id"],tab.c.sha256==fingerprint)).mappings().first()
        if prior:
            return dict(prior)
        row=dict(id=uid(),equipment_id=equipment,defect_id=manifest["defect_id"],source_ref=manifest["source_ref"],
            sha256=fingerprint,payload=encoded(manifest),status="pending_review",actor=actor,created_at=timestamp())
        conn.execute(tab.insert().values(**row))
        audit(conn,t,None,actor,"library_imported",{"import_id":row["id"],"sha256":fingerprint,"equipment_id":equipment})
        return dict(conn.execute(select(tab).where(tab.c.id==row["id"])).mappings().one())

def transition(engine,principal,equipment,import_id,operation,expected_hash,note=None):
    actor=authorize(principal,equipment,{"reviewer"} if operation in {"approve","reject"} else {"manager"})
    if operation not in {"approve","reject","publish","withdraw"}:
        raise RuleError("unknown_operation")
    with write_tx(engine) as conn:
        t=reflected(conn,"library_imports","audit_events","procedure_versions","procedure_steps")
        tab=t["library_imports"]
        row=conn.execute(select(tab).where(tab.c.id==import_id,tab.c.equipment_id==equipment)).mappings().first()
        if not row:
            raise RuleError("unknown_import")
        if row["sha256"]!=expected_hash:
            raise RuleError("version_conflict")
        payload=json.loads(row["payload"])
        if digest(payload)!=row["sha256"]:
            raise RuleError("invalid_library_manifest")
        if operation in {"approve","reject"}:
            note=identifier(note,512)
            if actor==row["actor"]:
                raise RuleError("independent_review_required")
            next_status="approved" if operation=="approve" else "rejected"
            if row["status"]==next_status and row["reviewer"]==actor and row["review_note"]==note:
                return dict(row)
            if row["status"]!="pending_review":
                raise RuleError("invalid_transition")
            fields=dict(status=next_status,reviewer=actor,review_note=note,reviewed_at=timestamp())
        elif operation=="publish":
            if row["status"]=="published":
                return dict(row)
            if row["status"]!="approved" or actor==row["reviewer"]:
                raise RuleError("independent_review_required")
            p,s=t["procedure_versions"],t["procedure_steps"]
            version=(conn.execute(select(func.max(p.c.version)).where(p.c.equipment_id==equipment,p.c.defect_id==row["defect_id"])).scalar() or 0)+1
            pid=uid()
            conn.execute(p.insert().values(id=pid,equipment_id=equipment,defect_id=row["defect_id"],version=version,status="synthetic_approved",title=payload["title"]))
            for key,node in DEMO_STEPS.items():
                data={k:v for k,v in node.items() if k!="text"}
                if node["kind"]=="question":
                    data["choices"]={c:dict(v,next=payload["edges"][key][c]) for c,v in node["choices"].items()}
                conn.execute(s.insert().values(id=uid(),procedure_id=pid,step_key=key,instruction=node["text"],branch_json=encoded(data)))
            graph(conn,pid,equipment,row["defect_id"])
            fields=dict(status="published",procedure_id=pid,published_at=timestamp())
        else:
            note=identifier(note,512)
            if row["status"]=="withdrawn":
                return dict(row)
            if row["status"]!="published":
                raise RuleError("invalid_transition")
            p=t["procedure_versions"]
            conn.execute(p.update().where(p.c.id==row["procedure_id"]).values(status="withdrawn"))
            fields=dict(status="withdrawn")
        conn.execute(tab.update().where(tab.c.id==import_id).values(**fields))
        audit(conn,t,None,actor,"library_"+operation,{"import_id":import_id,"sha256":expected_hash,"note":note,"equipment_id":equipment})
        return dict(conn.execute(select(tab).where(tab.c.id==import_id)).mappings().one())

def listing(engine,principal,equipment):
    guard(engine)
    authorize(principal,equipment,{"manager","reviewer","operator"})
    with engine.connect() as conn:
        tab=reflected(conn,"library_imports")["library_imports"]
        return [dict(r) for r in conn.execute(select(tab).where(tab.c.equipment_id==equipment).order_by(tab.c.created_at.desc(),tab.c.id)).mappings()]
