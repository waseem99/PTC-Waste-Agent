"""Synthetic service-level commands, not an authenticated production API."""
from dataclasses import dataclass
import json
from sqlalchemy import select, and_
from backend.intelligence.common import reflected, write_tx, guard, RuleError, uid, digest, encoded, timestamp, identifier, utc

@dataclass(frozen=True)
class Principal:
    actor: str
    role: str
    equipment_ids: frozenset[str]

def authorize(principal, equipment_id, roles):
    if not isinstance(principal, Principal) or principal.role not in roles or equipment_id not in principal.equipment_ids:
        raise RuleError("forbidden")
    return identifier(principal.actor)

def audit(conn, t, case_id, actor, kind, detail):
    conn.execute(t["audit_events"].insert().values(id=uid(), case_id=case_id, actor=actor,
        event_type=kind, created_at=timestamp(), detail=encoded(detail)))

def case_tables(conn):
    return reflected(conn, "cases", "case_context", "case_commands", "audit_events", "equipment",
        "corrective_actions", "case_reviews", "target_evaluations", "case_evidence", "metric_snapshots")

def by_key(conn, t, key):
    return conn.execute(select(t["cases"]).where(t["cases"].c.breach_key == key)).mappings().first()

def create_case(conn, t, *, equipment_id, key, actor, origin, summary, target_id=None, metric=None,
                defect_id=None, start=None, end=None, severity=None):
    existing = by_key(conn,t,key)
    if existing:
        return existing["id"], False
    recurrence = None
    if origin == "automatic":
        c, ctx = t["cases"], t["case_context"]
        recurrence = conn.execute(select(c.c.id).join(ctx,ctx.c.case_id == c.c.id).where(
            c.c.equipment_id == equipment_id, ctx.c.origin == "automatic",
            ctx.c.metric == metric, ctx.c.defect_id == defect_id, ctx.c.ends_at <= start
        ).order_by(ctx.c.ends_at.desc(),c.c.id).limit(1)).scalar()
    case_id = uid()
    conn.execute(t["cases"].insert().values(id=case_id,equipment_id=equipment_id,target_id=target_id,
        breach_key=key,status="open",row_version=1,created_at=timestamp()))
    conn.execute(t["case_context"].insert().values(case_id=case_id,origin=origin,summary=summary,
        metric=metric,defect_id=defect_id,starts_at=start,ends_at=end,severity=severity,recurrence_of=recurrence))
    audit(conn,t,case_id,actor,"case_created",dict(origin=origin,recurrence_of=recurrence,target_id=target_id))
    return case_id, True

def manual_case(engine, principal, equipment_id, command_key, summary):
    actor = authorize(principal,equipment_id,{"operator","manager"})
    command_key, summary = identifier(command_key), identifier(summary,2000)
    key = "manual:" + digest([actor,equipment_id,command_key])
    with write_tx(engine) as conn:
        t = case_tables(conn)
        if not conn.execute(select(t["equipment"].c.id).where(t["equipment"].c.id == equipment_id)).first():
            raise RuleError("unknown_equipment")
        case_id, created = create_case(conn,t,equipment_id=equipment_id,key=key,actor=actor,origin="manual",summary=summary)
        if not created:
            old = conn.execute(select(t["case_context"].c.summary).where(t["case_context"].c.case_id == case_id)).scalar_one()
            if old != summary:
                raise RuleError("idempotency_conflict")
        return case_id

def read_case(engine, principal, case_id):
    guard(engine)
    with engine.connect() as conn:
        t = case_tables(conn)
        c, ctx = t["cases"], t["case_context"]
        row = conn.execute(select(c,ctx).join(ctx,ctx.c.case_id == c.c.id).where(c.c.id == case_id)).mappings().first()
        if not row:
            raise RuleError("unknown_case")
        authorize(principal,row["equipment_id"],{"operator","manager","reviewer"})
        return dict(row)

def command(engine, principal, case_id, expected_version, command_key, operation, *, note=None, owner=None, evidence_ref=None, effective_at=None):
    command_key = identifier(command_key)
    if type(expected_version) is not int or expected_version < 1:
        raise RuleError("invalid_version")
    if operation not in {"assign","start","record_action","submit_review","approve","reject","escalate","resume"}:
        raise RuleError("unknown_operation")
    if note is not None:
        note = identifier(note,2000)
    if owner is not None:
        owner = identifier(owner)
    if evidence_ref is not None:
        evidence_ref = identifier(evidence_ref,256)
    effective = utc(effective_at) if effective_at is not None else None
    with write_tx(engine) as conn:
        t = case_tables(conn)
        c, commands = t["cases"], t["case_commands"]
        row = conn.execute(select(c).where(c.c.id == case_id)).mappings().first()
        if not row:
            raise RuleError("unknown_case")
        roles = {"manager"} if operation == "assign" else {"reviewer"} if operation in {"approve","reject"} else {"operator","manager","reviewer"} if operation == "escalate" else {"operator","manager"}
        actor = authorize(principal,row["equipment_id"],roles)
        fp = digest([actor,principal.role,expected_version,operation,note,owner,evidence_ref,effective])
        replay = conn.execute(select(commands).where(commands.c.case_id == case_id,commands.c.command_key == command_key)).mappings().first()
        if replay:
            if replay["fingerprint"] != fp:
                raise RuleError("idempotency_conflict")
            return json.loads(replay["result_json"])
        if row["row_version"] != expected_version:
            raise RuleError("version_conflict")
        old = row["status"]
        new, next_owner = old, row["owner"]
        if operation == "assign":
            if old == "closed" or owner is None:
                raise RuleError("invalid_assignment")
            next_owner = owner
        elif operation == "start" and old == "open":
            if row["owner"] is None or (principal.role == "operator" and actor != row["owner"]):
                raise RuleError("assigned_owner_required")
            new = "investigating"
        elif operation == "record_action" and old == "investigating":
            if not note or row["owner"] is None or (principal.role == "operator" and actor != row["owner"]):
                raise RuleError("action_and_owner_required")
            ctx = conn.execute(select(t["case_context"]).where(t["case_context"].c.case_id==case_id)).mappings().one()
            from backend.agents.studio import require_review
            require_review(conn,row,operation)
            action_time = effective if effective is not None else ctx["ends_at"]
            if ctx["ends_at"] is not None and action_time < ctx["ends_at"]:
                raise RuleError("action_before_breach_end")
            conn.execute(t["corrective_actions"].insert().values(id=uid(),case_id=case_id,actor=actor,effective_at=action_time,
                idempotency_key=command_key,description=note,created_at=timestamp()))
            new = "action_recorded"
        elif operation == "submit_review" and old == "action_recorded":
            if principal.role == "operator" and actor != row["owner"]:
                raise RuleError("assigned_owner_required")
            new = "awaiting_verification"
        elif operation in {"approve","reject"} and old == "awaiting_verification":
            actions = t["corrective_actions"]
            action = conn.execute(select(actions).where(actions.c.case_id == case_id).order_by(actions.c.created_at.desc(),actions.c.id).limit(1)).mappings().first()
            if action is None or actor == action["actor"] or actor == row["owner"] or not note or not evidence_ref:
                raise RuleError("independent_review_and_evidence_required")
            from backend.intelligence.verification import resolve
            measured=resolve(conn,row,action,evidence_ref)
            decision="approve" if operation=="approve" and measured["passed"] else "reject"
            if decision=="approve":
                from backend.agents.studio import require_review
                require_review(conn,row,operation,evidence_ref)
            review_id=uid()
            conn.execute(t["case_reviews"].insert().values(id=review_id,case_id=case_id,reviewer=actor,
                decision=decision,idempotency_key=command_key,created_at=timestamp()))
            if "evaluations" in measured:
                # Schema 0008 action_verifications references waste reports only.
                audit(conn,t,case_id,actor,"operational_verification",
                      dict(action=action["id"],review=review_id,decision=decision,**measured))
            else:
                v=reflected(conn,"action_verifications")["action_verifications"]
                conn.execute(v.insert().values(id=uid(),case_id=case_id,action_id=action["id"],review_id=review_id,
                    created_at=timestamp(),**{k:measured[k] for k in ("report_id","source_id","target_id","numerator","denominator","value","threshold","passed")}))
            new = "closed" if decision == "approve" else "investigating"
        elif operation == "escalate" and old not in {"closed","escalated"}:
            if principal.role=="operator" and actor!=row["owner"]:
                raise RuleError("assigned_owner_required")
            if principal.role=="reviewer" and old!="awaiting_verification":
                raise RuleError("forbidden")
            if not note:
                raise RuleError("escalation_reason_required")
            new = "escalated"
        elif operation == "resume" and old == "escalated" and principal.role == "manager":
            if not note:
                raise RuleError("resume_reason_required")
            new = "investigating"
        else:
            raise RuleError("invalid_transition")
        if conn.execute(c.update().where(and_(c.c.id == case_id,c.c.row_version == expected_version)).values(
            status=new,owner=next_owner,row_version=expected_version+1)).rowcount != 1:
            raise RuleError("version_conflict")
        audit(conn,t,case_id,actor,"case_"+operation,dict(before=old,after=new,owner=next_owner,note=note,evidence_ref=evidence_ref,version=expected_version+1))
        result = dict(case_id=case_id,status=new,owner=next_owner,row_version=expected_version+1)
        conn.execute(commands.insert().values(id=uid(),case_id=case_id,command_key=command_key,fingerprint=fp,result_json=encoded(result)))
        return result
