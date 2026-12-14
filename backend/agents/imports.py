"""Synthetic-only structured library import with independent, all-path review."""
import json
import re
from sqlalchemy import select,func
from backend.agents.library import DEMO_STEPS,graph
from backend.intelligence.common import reflected,guard,write_tx,uid,timestamp,encoded,digest,RuleError,identifier
from backend.intelligence.cases import authorize,audit

MAX_PATHS=128

def normalize(payload):
    if not isinstance(payload,dict) or set(payload)!={"schema_version","mode","defect_id","title","source_ref","edges"}:
        raise RuleError("invalid_import_schema")
    if type(payload["schema_version"]) is not int or payload["schema_version"]!=1 or payload["mode"]!="synthetic":
        raise RuleError("synthetic_import_required")
    defect=identifier(payload["defect_id"],64)
    title=identifier(payload["title"],256)
    source=identifier(payload["source_ref"])
    if not title.startswith("Synthetic ") or not re.fullmatch(r"DEMO-[A-Z0-9-]{1,80}",source):
        raise RuleError("synthetic_import_required")
    edges=payload["edges"]
    expected={k:v for k,v in DEMO_STEPS.items() if v["kind"]=="question"}
    if not isinstance(edges,dict) or set(edges)!=set(expected):
        raise RuleError("invalid_procedure_edges")
    for key,node in expected.items():
        choices=edges[key]
        if not isinstance(choices,dict) or set(choices)!=set(node["choices"]) or any(not isinstance(v,str) or v not in DEMO_STEPS for v in choices.values()):
            raise RuleError("invalid_procedure_edges")
    return dict(schema_version=1,mode="synthetic",defect_id=defect,title=title,source_ref=source,edges=edges)

def paths(steps):
    output=[]
    def visit(key,trail):
        node=steps[key]
        if node["kind"]!="question":
            path=trail+[key]
            output.append(dict(id=digest(path),steps=path,terminal=node["kind"]))
            if len(output)>MAX_PATHS:
                raise RuleError("path_limit")
            return
        for choice,opt in sorted(node["choices"].items()):
            visit(opt["next"],trail+[key+":"+choice])
    visit("review_evidence",[])
    return output

def tables(conn):
    return reflected(conn,"equipment","defects","procedure_versions","procedure_steps","procedure_imports","audit_events")

def known(conn,table,pk):
    return conn.execute(select(table.c.id).where(table.c.id==pk)).first() is not None

def import_draft(engine,principal,equipment_id,command_key,payload):
    actor=authorize(principal,equipment_id,{"manager"})
    key=identifier(command_key)
    payload=normalize(payload)
    fp=digest(payload)
    with write_tx(engine) as conn:
        t=tables(conn)
        i,p,s=t["procedure_imports"],t["procedure_versions"],t["procedure_steps"]
        if not known(conn,t["equipment"],equipment_id) or not known(conn,t["defects"],payload["defect_id"]):
            raise RuleError("unknown_equipment_or_defect")
        old=conn.execute(select(i).where(i.c.equipment_id==equipment_id,i.c.author==actor,i.c.command_key==key)).mappings().first()
        if old:
            if old["fingerprint"]!=fp:
                raise RuleError("idempotency_conflict")
            return old["id"]
        version=(conn.execute(select(func.max(p.c.version)).where(p.c.equipment_id==equipment_id,p.c.defect_id==payload["defect_id"])).scalar() or 0)+1
        pid,import_id=uid(),uid()
        conn.execute(p.insert().values(id=pid,equipment_id=equipment_id,defect_id=payload["defect_id"],version=version,status="synthetic_draft",title=payload["title"]))
        for step_key,node in DEMO_STEPS.items():
            data={k:v for k,v in node.items() if k!="text"}
            if node["kind"]=="question":
                data["choices"]={k:dict(v,next=payload["edges"][step_key][k]) for k,v in node["choices"].items()}
            conn.execute(s.insert().values(id=uid(),procedure_id=pid,step_key=step_key,instruction=node["text"],branch_json=encoded(data)))
        _,steps=graph(conn,pid,equipment_id,payload["defect_id"],status="synthetic_draft")
        reviewed_paths=paths(steps)
        conn.execute(i.insert().values(id=import_id,equipment_id=equipment_id,procedure_id=pid,command_key=key,author=actor,
            source_ref=payload["source_ref"],fingerprint=fp,paths_json=encoded(reviewed_paths),status="draft",created_at=timestamp()))
        audit(conn,t,None,actor,"procedure_imported",dict(import_id=import_id,procedure_id=pid,version=version,path_count=len(reviewed_paths),fingerprint=fp))
        return import_id

def load(conn,t,equipment_id,import_id):
    i,p=t["procedure_imports"],t["procedure_versions"]
    row=conn.execute(select(i,p.c.defect_id,p.c.version,p.c.title,p.c.status.label("procedure_status"))
        .join(p,p.c.id==i.c.procedure_id).where(i.c.id==import_id,i.c.equipment_id==equipment_id)).mappings().first()
    if row is None:
        raise RuleError("unknown_import")
    return dict(row)

def review(engine,principal,equipment_id,import_id,decision,path_ids,note):
    actor=authorize(principal,equipment_id,{"reviewer"})
    note=identifier(note,2000)
    if decision not in {"approve","reject"} or not isinstance(path_ids,list) or any(not isinstance(x,str) for x in path_ids) or len(path_ids)>MAX_PATHS or len(set(path_ids))!=len(path_ids):
        raise RuleError("invalid_review")
    with write_tx(engine) as conn:
        t=tables(conn)
        row=load(conn,t,equipment_id,import_id)
        if actor==row["author"]:
            raise RuleError("independent_reviewer_required")
        if row["status"]!="draft":
            raise RuleError("invalid_transition")
        _,steps=graph(conn,row["procedure_id"],equipment_id,row["defect_id"],status="synthetic_draft")
        required=paths(steps)
        if required!=json.loads(row["paths_json"]):
            raise RuleError("procedure_changed")
        if decision=="approve" and set(path_ids)!={x["id"] for x in required}:
            raise RuleError("all_paths_review_required")
        if decision=="reject" and not set(path_ids)<={x["id"] for x in required}:
            raise RuleError("invalid_review")
        state="approved" if decision=="approve" else "rejected"
        conn.execute(t["procedure_imports"].update().where(t["procedure_imports"].c.id==import_id).values(status=state,reviewer=actor,review_note=note,reviewed_at=timestamp()))
        conn.execute(t["procedure_versions"].update().where(t["procedure_versions"].c.id==row["procedure_id"]).values(status="synthetic_"+state+"_draft"))
        audit(conn,t,None,actor,"procedure_reviewed",dict(import_id=import_id,decision=decision,path_ids=path_ids,note=note))
        return state

def publish(engine,principal,equipment_id,import_id):
    actor=authorize(principal,equipment_id,{"manager"})
    with write_tx(engine) as conn:
        t=tables(conn)
        row=load(conn,t,equipment_id,import_id)
        if row["status"]=="published":
            return "published"
        if row["status"]!="approved" or not row["reviewer"] or row["reviewer"] in {actor,row["author"]}:
            raise RuleError("independent_approval_required")
        p=t["procedure_versions"]
        if conn.execute(select(p.c.id).where(p.c.equipment_id==equipment_id,p.c.defect_id==row["defect_id"],
                p.c.version>row["version"],p.c.status.in_(["synthetic_approved","withdrawn"]))).first():
            raise RuleError("stale_procedure")
        _,steps=graph(conn,row["procedure_id"],equipment_id,row["defect_id"],status="synthetic_approved_draft")
        if paths(steps)!=json.loads(row["paths_json"]):
            raise RuleError("procedure_changed")
        conn.execute(p.update().where(p.c.id==row["procedure_id"]).values(status="synthetic_approved"))
        conn.execute(t["procedure_imports"].update().where(t["procedure_imports"].c.id==import_id).values(status="published",published_at=timestamp()))
        audit(conn,t,None,actor,"procedure_published",dict(import_id=import_id,procedure_id=row["procedure_id"],reviewer=row["reviewer"]))
        return "published"

def withdraw(engine,principal,equipment_id,import_id,note):
    actor=authorize(principal,equipment_id,{"manager"})
    note=identifier(note,2000)
    with write_tx(engine) as conn:
        t=tables(conn)
        row=load(conn,t,equipment_id,import_id)
        if row["status"]!="published":
            raise RuleError("invalid_transition")
        conn.execute(t["procedure_versions"].update().where(t["procedure_versions"].c.id==row["procedure_id"]).values(status="withdrawn"))
        conn.execute(t["procedure_imports"].update().where(t["procedure_imports"].c.id==import_id).values(status="withdrawn"))
        audit(conn,t,None,actor,"procedure_withdrawn",dict(import_id=import_id,note=note))
        return "withdrawn"

def inspect(engine,principal,equipment_id,import_id):
    guard(engine)
    authorize(principal,equipment_id,{"manager","reviewer"})
    with engine.connect() as conn:
        row=load(conn,tables(conn),equipment_id,import_id)
        row["paths"]=json.loads(row.pop("paths_json"))
        # Include exact prompts and routing for reviewers, not just terminal names.
        status=row["procedure_status"]
        if status!="withdrawn":
            _,steps=graph(conn,row["procedure_id"],equipment_id,row["defect_id"],status=status)
            row["steps"]=steps
        else:
            row["steps"]={}
        return row
