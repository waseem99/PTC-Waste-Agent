"""Scoped, version-pinned synthetic procedures. Never operational instructions."""
from copy import deepcopy
import json
from sqlalchemy import select
from backend.intelligence.common import reflected, RuleError

# These texts are invented and approved only for testing the workflow.
DEMO_STEPS = {
    "review_evidence": {"kind":"question","text":"Have you reviewed the synthetic report evidence for this case?",
        "choices":{"yes":{"label":"Yes, reviewed","next":"record_observation"},
                   "no":{"label":"Not yet","next":"collect_evidence"},
                   "unknown":{"label":"Unsure","next":"human_review"}}},
    "record_observation":{"kind":"question","text":"Is a documented synthetic observation available?",
        "choices":{"yes":{"label":"Observation available","next":"document_action"},
                   "no":{"label":"No observation","next":"collect_evidence"},
                   "unknown":{"label":"Unsure","next":"human_review"}}},
    "document_action":{"kind":"recommendation","text":"Demo recommendation: document the observation and submit it to an authorized reviewer. Do not change equipment settings."},
    "collect_evidence":{"kind":"recommendation","text":"Demo recommendation: request the missing report or observation from the responsible human reviewer. Do not infer missing facts."},
    "human_review":{"kind":"escalate","text":"The simulated procedure cannot resolve this observation. Request authorized human assistance."}
}

def synthetic_steps(defect):
    steps = deepcopy(DEMO_STEPS)
    if defect == "D-B":
        steps["record_observation"]["choices"]["yes"]["next"] = "verify_window"
        for key, prompt, target in (
            ("verify_window", "Does the evidence cover the entire interval with one accepted revision per report?", "verify_tags"),
            ("verify_tags", "Can the attributed tag quantities be traced to the same reports and counting unit?", "document_action"),
        ):
            steps[key] = {
                "kind": "question", "text": prompt,
                "choices": {
                    "yes": {"label": "Verified", "next": target},
                    "no": {"label": "Evidence missing", "next": "collect_evidence"},
                    "unknown": {"label": "Conflicting or unclear", "next": "human_review"},
                },
            }
    return steps


def install_demo_library(conn, equipment="DEMO-01"):
    from backend.ingestion.fleet import PROFILES
    if equipment not in PROFILES:
        raise RuleError("unknown_demo_equipment")
    t=reflected(conn,"procedure_versions","procedure_steps")
    p,s=t["procedure_versions"],t["procedure_steps"]
    for defect in ("D-A","D-B"):
        pid="demo-procedure-"+defect+"-v1"
        if equipment != "DEMO-01":
            pid = equipment + "-" + pid
        if conn.execute(select(p.c.id).where(p.c.id==pid)).first():
            continue
        conn.execute(p.insert().values(id=pid,equipment_id=equipment,defect_id=defect,version=1,
            status="synthetic_approved",title="Synthetic evidence review "+defect))
        for key,step in synthetic_steps(defect).items():
            conn.execute(s.insert().values(id=pid+"-"+key,procedure_id=pid,step_key=key,
                instruction=step["text"],branch_json=json.dumps({k:v for k,v in step.items() if k!="text"})))

def procedure_tables(conn):
    return reflected(conn,"procedure_versions","procedure_steps")

def available(conn,equipment,defect=None):
    p=procedure_tables(conn)["procedure_versions"]
    q=select(p).where(p.c.equipment_id==equipment,p.c.status.in_(["synthetic_approved","withdrawn"]))
    if defect is not None:
        q=q.where(p.c.defect_id==defect)
    result={}
    for row in conn.execute(q.order_by(p.c.version.desc(),p.c.id)).mappings():
        result.setdefault(row["defect_id"],dict(row))
    return [v for v in result.values() if v["status"]=="synthetic_approved"]

def graph(conn,procedure_id,equipment,defect):
    t=procedure_tables(conn)
    p,s=t["procedure_versions"],t["procedure_steps"]
    procedure=conn.execute(select(p).where(p.c.id==procedure_id,p.c.equipment_id==equipment,
        p.c.defect_id==defect,p.c.status=="synthetic_approved")).mappings().first()
    if not procedure:
        raise RuleError("procedure_unavailable")
    rows=conn.execute(select(s).where(s.c.procedure_id==procedure_id)).mappings().all()
    if not 1<=len(rows)<=64:
        raise RuleError("invalid_procedure")
    result={}
    try:
        for row in rows:
            obj=json.loads(row["branch_json"])
            kind=obj["kind"]
            if kind not in {"question","recommendation","escalate"} or not row["instruction"]:
                raise ValueError()
            if kind=="question":
                options=obj["choices"]
                if not isinstance(options,dict) or not 1<=len(options)<=8:
                    raise ValueError()
                for key,option in options.items():
                    if not isinstance(key,str) or not isinstance(option["label"],str) or not isinstance(option["next"],str):
                        raise ValueError()
            elif "choices" in obj:
                raise ValueError()
            result[row["step_key"]]=dict(obj,text=row["instruction"],id=row["id"])
        seen=set()
        visiting=set()
        def walk(key):
            if key in visiting or key not in result:
                raise ValueError()
            if key in seen:
                return
            visiting.add(key)
            for option in result[key].get("choices",{}).values():
                walk(option["next"])
            visiting.remove(key)
            seen.add(key)
        walk("review_evidence")
        if len(seen)!=len(result):
            raise ValueError()
    except (TypeError,ValueError,KeyError,AttributeError):
        raise RuleError("invalid_procedure") from None
    return dict(procedure),result
