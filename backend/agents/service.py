"""Structured, deterministic Waste/Technical Agent adapter.

All writes are explicitly human-invoked under the existing local demo gate.
"""
from sqlalchemy import select, func, and_
import json
from backend.intelligence.common import reflected, guard, write_tx, uid, timestamp, encoded, digest, RuleError, identifier, begin_read
from backend.intelligence.cases import authorize, audit
from backend.agents.library import available, graph
from backend.intelligence.targets import source_is_rejected

def tables(conn):
    return reflected(conn,"cases","case_context","target_evaluations","target_versions",
        "agent_sessions","agent_messages","agent_commands","audit_events","case_responses")

def context(conn,t,case_id,principal,write=False):
    c,x=t["cases"],t["case_context"]
    row=conn.execute(select(c,x).join(x,x.c.case_id==c.c.id).where(c.c.id==case_id)).mappings().first()
    if not row:
        raise RuleError("unknown_case")
    actor=authorize(principal,row["equipment_id"],{"operator","manager"} if write else {"operator","manager","reviewer"})
    if write and principal.role=="operator" and row["owner"]!=actor:
        raise RuleError("forbidden")
    return dict(row),actor

def session(conn,t,case_id):
    s=t["agent_sessions"]
    row=conn.execute(select(s).where(s.c.case_id==case_id)).mappings().first()
    return dict(row) if row else None

def emit(conn,t,s,speaker,text,meta=None):
    m=t["agent_messages"]
    seq=conn.execute(select(func.max(m.c.sequence)).where(m.c.session_id==s["id"])).scalar_one() or 0
    conn.execute(m.insert().values(id=uid(),session_id=s["id"],sequence=seq+1,speaker=speaker,text=text,
        metadata_json=encoded(meta or {}),created_at=timestamp()))

def update(conn,t,s,**changes):
    s.update(changes)
    conn.execute(t["agent_sessions"].update().where(t["agent_sessions"].c.id==s["id"]).values(**changes))

def handoff(conn,t,s,case,defect):
    candidates=available(conn,case["equipment_id"],defect)
    if not candidates:
        update(conn,t,s,state="needs_human",step_key=None,defect_id=defect)
        emit(conn,t,s,"technical","No approved synthetic procedure matches this equipment and defect. Human assistance required.")
        return
    proc=candidates[0]
    try:
        _,steps=graph(conn,proc["id"],case["equipment_id"],defect)
    except RuleError:
        update(conn,t,s,state="needs_human",step_key=None,defect_id=defect)
        emit(conn,t,s,"technical","The scoped procedure is unavailable or invalid. Human assistance required.")
        return
    update(conn,t,s,procedure_id=proc["id"],defect_id=defect)
    emit(conn,t,s,"technical","Received case context. Using synthetic procedure "+proc["title"]+" / version "+str(proc["version"])+".",
        {"procedure_id":proc["id"],"version":proc["version"],"defect_id":defect})
    show_step(conn,t,s,steps,"review_evidence")

def show_step(conn,t,s,steps,key):
    step=steps[key]
    state={"question":"question","recommendation":"recommendation","escalate":"needs_human"}[step["kind"]]
    update(conn,t,s,state=state,step_key=key)
    emit(conn,t,s,"technical",step["text"],{"step_key":key,"procedure_id":s["procedure_id"],"kind":step["kind"]})

def latest_evaluation(conn,t,case):
    ev,tar=t["target_evaluations"],t["target_versions"]
    return conn.execute(select(ev,tar.c.threshold,tar.c.metric,tar.c.defect_id,tar.c.version.label("target_version"))
        .join(tar,tar.c.id==ev.c.target_id).where(ev.c.case_id==case["id"])
        .order_by(ev.c.evaluated_at.desc(),ev.c.id.desc()).limit(1)).mappings().first()

def evidence_current(conn,row):
    if not row or row["status"]!="breach" or row["value"] is None:
        return False
    ids=json.loads(row["source_ids"])
    if not ids:
        return False
    h=reflected(conn,"source_heads")["source_heads"]
    current=set(conn.execute(select(h.c.source_id).where(h.c.source_id.in_(ids))).scalars())
    return current==set(ids) and not any(source_is_rejected(conn,sid) for sid in ids)

def blocked(conn,t,case,s):
    if not s or s["state"] not in {"choose_defect","question","recommendation"}:
        return None
    if case["origin"]=="automatic":
        latest=latest_evaluation(conn,t,case)
        if not evidence_current(conn,latest):
            return "evidence_changed_or_unavailable"
        m=t["agent_messages"]
        last=conn.execute(select(m.c.metadata_json).where(m.c.session_id==s["id"],m.c.speaker=="waste").order_by(m.c.sequence.desc()).limit(1)).scalar()
        if not last or json.loads(last).get("evaluation_id")!=latest["id"]:
            return "evidence_changed_or_unavailable"
    if s["procedure_id"]:
        try:
            graph(conn,s["procedure_id"],case["equipment_id"],s["defect_id"])
        except RuleError:
            return "procedure_withdrawn_or_invalid"
    return None

def view(conn,t,case,s):
    choices=[]
    recommendation=None
    reason=blocked(conn,t,case,s)
    active=case["status"]=="investigating"
    if s:
        if active and not reason and s["state"]=="choose_defect":
            choices=[{"id":p["defect_id"],"label":p["defect_id"]} for p in available(conn,case["equipment_id"])]
        elif active and not reason and s["state"] in {"question","recommendation"}:
            try:
                _,steps=graph(conn,s["procedure_id"],case["equipment_id"],s["defect_id"])
                step=steps[s["step_key"]]
                if s["state"]=="question":
                    choices=[{"id":k,"label":v["label"]} for k,v in step["choices"].items()]
                else:
                    recommendation=step["text"]
            except (RuleError,KeyError):
                # Read-only view must never mutate or display withdrawn guidance.
                recommendation=None
        m=t["agent_messages"]
        messages=[dict(sequence=x["sequence"],speaker=x["speaker"],text=x["text"],metadata=json.loads(x["metadata_json"]))
            for x in conn.execute(select(m).where(m.c.session_id==s["id"]).order_by(m.c.sequence)).mappings()]
    else:
        messages=[]
    return dict(mode="synthetic",case_id=case["id"],case_version=case["row_version"],case_status=case["status"],
        session_id=s["id"] if s else None,version=s["version"] if s else 0,
        state="needs_human" if reason else s["state"] if s else "not_started",blocked_reason=reason,procedure_id=s["procedure_id"] if s else None,
        defect_id=s["defect_id"] if s else None,step_key=s["step_key"] if s else None,
        choices=choices,recommendation=recommendation,messages=messages)

def read(engine,principal,case_id):
    guard(engine)
    with engine.connect() as conn:
        begin_read(conn)
        t=tables(conn)
        case,_=context(conn,t,case_id,principal)
        return view(conn,t,case,session(conn,t,case_id))

def explain(conn,t,s,case):
    row=latest_evaluation(conn,t,case)
    if evidence_current(conn,row):
        unit="" if row["metric"]=="stop_count" else "%"
        emit(conn,t,s,"waste","Recorded synthetic "+row["metric"].replace("_"," ")+" breach: "+str(row["value"])+unit+" against "+str(row["threshold"])+unit+".",
            {"evaluation_id":row["id"],"target_id":row["target_id"],"target_version":row["target_version"],
             "source_ids":json.loads(row["source_ids"]),"report_ids":json.loads(row["report_ids"]),
             "numerator":row["numerator"],"denominator":row["denominator"],"severity":row["severity"]})
        from backend.intelligence import operational
        if row["metric"] in operational.METRICS:
            lead=operational.specialist(row["metric"])
            emit(conn,t,s,"technical",lead["hypothesis"]+" "+lead["action"],
                 {"specialist":lead["agent"],"evaluation_id":row["id"]})
        return True
    if case["origin"]=="automatic":
        emit(conn,t,s,"waste","The latest recorded evaluation does not establish a current breach. Review the existing evidence with a human.",
            {"evaluation_id":row["id"] if row else None,"status":row["status"] if row else "unavailable"})
        update(conn,t,s,state="needs_human")
        return False
    emit(conn,t,s,"waste","Manual investigation: no threshold breach is assumed. Passing the case context to the Technical Agent.")
    return True

def advance(engine,principal,case_id,*,expected_version,expected_case_version,command_key,operation,choice=None,observation=None):
    command_key=identifier(command_key)
    if type(expected_version) is not int or expected_version<0 or type(expected_case_version) is not int or expected_case_version<1:
        raise RuleError("invalid_version")
    if operation not in {"start","choose_defect","answer","ask","escalate","resume"}:
        raise RuleError("unknown_operation")
    if choice is not None:
        choice=identifier(choice)
    if observation is not None:
        observation=identifier(observation,1000)
    with write_tx(engine) as conn:
        t=tables(conn)
        case,actor=context(conn,t,case_id,principal,write=True)
        s=session(conn,t,case_id)
        fp=digest([actor,principal.role,expected_version,expected_case_version,operation,choice,observation])
        cmd=t["agent_commands"]
        if s:
            replay=conn.execute(select(cmd).where(cmd.c.session_id==s["id"],cmd.c.command_key==command_key)).mappings().first()
            if replay:
                if replay["fingerprint"]!=fp:
                    raise RuleError("idempotency_conflict")
                stored=json.loads(replay["result_json"])
                if blocked(conn,t,case,s) or stored["version"]!=s["version"] or stored["case_version"]!=case["row_version"]:
                    return view(conn,t,case,s)
                return stored
        if case["row_version"]!=expected_case_version or (s["version"] if s else 0)!=expected_version:
            raise RuleError("version_conflict")
        if case["status"]!="investigating":
            raise RuleError("investigating_case_required")
        if operation=="start" and not s:
            s=dict(id=uid(),case_id=case_id,procedure_id=None,defect_id=None,state="choose_defect",step_key=None,version=1,
                created_at=timestamp(),updated_at=timestamp())
            conn.execute(t["agent_sessions"].insert().values(**s))
            if explain(conn,t,s,case):
                if case["defect_id"] is not None:
                    handoff(conn,t,s,case,case["defect_id"])
                elif available(conn,case["equipment_id"]):
                    emit(conn,t,s,"technical","Case context received. Select an observed defect; no root cause is inferred.")
                else:
                    update(conn,t,s,state="needs_human")
                    emit(conn,t,s,"technical","No approved synthetic procedure for this equipment. Human assistance required.")
        elif s:
            reason=blocked(conn,t,case,s)
            if reason:
                update(conn,t,s,state="needs_human",step_key=None)
                emit(conn,t,s,"technical","Evidence or procedure changed. Stop guidance and request human assistance.",{"reason":reason})
            if reason and operation!="escalate":
                # Persist the stop, never accept a stale answer or advance the tree.
                pass
            elif operation=="resume" and s["state"]=="escalated" and principal.role=="manager":
                update(conn,t,s,state="choose_defect",step_key=None,procedure_id=None,defect_id=None)
                emit(conn,t,s,"human","Manager resumed the synthetic guidance after case escalation.",{"actor":actor})
                if explain(conn,t,s,case):
                    if case["defect_id"] is not None:
                        handoff(conn,t,s,case,case["defect_id"])
                    elif available(conn,case["equipment_id"]):
                        emit(conn,t,s,"technical","Select an observed defect for the resumed case.")
                    else:
                        update(conn,t,s,state="needs_human")
                        emit(conn,t,s,"technical","No scoped procedure available. Human assistance required.")
            elif operation=="choose_defect" and s["state"]=="choose_defect":
                if choice not in {p["defect_id"] for p in available(conn,case["equipment_id"])}:
                    raise RuleError("invalid_defect_choice")
                emit(conn,t,s,"human","Selected observed defect: "+choice,{"actor":actor,"choice":choice})
                handoff(conn,t,s,case,choice)
            elif operation=="answer" and s["state"]=="question":
                try:
                    _,steps=graph(conn,s["procedure_id"],case["equipment_id"],s["defect_id"])
                    step=steps[s["step_key"]]
                except (RuleError,KeyError):
                    update(conn,t,s,state="needs_human",step_key=None)
                    emit(conn,t,s,"technical","The pinned procedure is no longer available. Human assistance required.")
                else:
                    if choice not in step["choices"]:
                        raise RuleError("invalid_answer")
                    option=step["choices"][choice]
                    emit(conn,t,s,"human",option["label"],{"actor":actor,"choice":choice,"observation":observation})
                    conn.execute(t["case_responses"].insert().values(id=uid(),case_id=case_id,step_id=step["id"],actor=actor,
                        idempotency_key="agent:"+digest([s["id"],command_key]),response=encoded({"choice":choice,"observation":observation}),created_at=timestamp()))
                    show_step(conn,t,s,steps,option["next"])
            elif operation=="ask" and s["state"] in {"choose_defect","question","recommendation"} and observation:
                emit(conn,t,s,"human",observation,{"actor":actor,"untrusted":True})
                update(conn,t,s,state="needs_human",step_key=None)
                emit(conn,t,s,"technical","Free-text requests are outside the approved synthetic decision tree. Human assistance required; no operational advice provided.")
            elif operation=="escalate" and s["state"]=="needs_human":
                if not observation:
                    raise RuleError("escalation_reason_required")
                c=t["cases"]
                if conn.execute(c.update().where(and_(c.c.id==case_id,c.c.row_version==expected_case_version))
                    .values(status="escalated",row_version=expected_case_version+1)).rowcount!=1:
                    raise RuleError("version_conflict")
                case.update(status="escalated",row_version=expected_case_version+1)
                update(conn,t,s,state="escalated",step_key=None)
                emit(conn,t,s,"human","Escalation requested: "+observation,{"actor":actor})
                audit(conn,t,case_id,actor,"case_escalate",{"before":"investigating","after":"escalated","note":observation,"version":case["row_version"]})
            else:
                raise RuleError("invalid_transition")
            update(conn,t,s,version=s["version"]+1,updated_at=timestamp())
        else:
            raise RuleError("invalid_transition")
        audit(conn,t,case_id,actor,"agent_"+operation,{"session_id":s["id"],"version":s["version"],"state":s["state"],"procedure_id":s["procedure_id"]})
        result=view(conn,t,case,s)
        conn.execute(cmd.insert().values(id=uid(),session_id=s["id"],command_key=command_key,fingerprint=fp,result_json=encoded(result)))
        return result
