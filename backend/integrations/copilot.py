"""Narrow, authenticated synthetic connector adapter; no autonomous approval."""
from typing import Literal
from datetime import timezone
from pydantic import BaseModel,Field,ConfigDict,StrictBool
from sqlalchemy import select
from backend.intelligence.common import guard,RuleError
from backend.agents.service import read,advance,context,tables

class ConnectorCommand(BaseModel):
    model_config=ConfigDict(extra="forbid")
    expected_version:int=Field(ge=0,strict=True)
    expected_case_version:int=Field(ge=1,strict=True)
    command_key:str=Field(min_length=1,max_length=128)
    operation:Literal["start","choose_defect","answer","ask","escalate","resume"]
    confirmed:StrictBool
    choice:str|None=Field(default=None,max_length=128)
    observation:str|None=Field(default=None,max_length=1000)

def evidence(engine,principal,case_id):
    guard(engine)
    with engine.connect() as conn:
        conn.exec_driver_sql("BEGIN")
        t=tables(conn)
        c,_=context(conn,t,case_id,principal)
        e,tar=t["target_evaluations"],t["target_versions"]
        row=conn.execute(select(e,tar.c.threshold,tar.c.metric,tar.c.version.label("target_version"))
            .join(tar,tar.c.id==e.c.target_id).where(e.c.case_id==case_id)
            .order_by(e.c.evaluated_at.desc(),e.c.id.desc()).limit(1)).mappings().first()
        result=dict(mode="synthetic",case_id=case_id,equipment_id=c["equipment_id"],case_status=c["status"],
            case_version=c["row_version"],origin=c["origin"],defect_id=c["defect_id"],evaluation_status="unavailable")
        if row:
            import json
            result.update(evaluation_status=row["status"],evaluation_id=row["id"],metric=row["metric"],
                value=None if row["value"] is None else str(row["value"]),threshold=str(row["threshold"]),
                target_version=row["target_version"],numerator=row["numerator"],denominator=row["denominator"],
                source_ids=json.loads(row["source_ids"]),report_ids=json.loads(row["report_ids"]),
                starts_at=row["starts_at"].replace(tzinfo=timezone.utc).isoformat(),
                ends_at=row["ends_at"].replace(tzinfo=timezone.utc).isoformat())
        return result

def guidance(engine,principal,case_id):
    state=read(engine,principal,case_id)
    # Do not relay arbitrary human observations or historical withdrawn instructions
    # to a model. The complete transcript is retained in the investigation record.
    messages=state.pop("messages")
    available=state["guidance_available"]
    state["current_prompt"]=None
    if available and state["state"] in {"question","recommendation","choose_defect","needs_human"}:
        if state["state"]=="choose_defect":
            state["current_prompt"]="Select an observed defect. Do not infer root cause."
        elif state["state"]=="needs_human":
            state["current_prompt"]="Human assistance required."
        else:
            last=next((m for m in reversed(messages) if m["speaker"]=="technical" and m["metadata"].get("step_key")==state["step_key"]),None)
            if last:
                state["current_prompt"]=last["text"]
    if not available:
        state.update(state="guidance_unavailable",choices=[],recommendation=None,current_prompt="Pinned procedure unavailable. Request human assistance.")
    if state["case_status"]!="investigating":
        state.update(choices=[],recommendation=None,current_prompt=None)
    return state

def execute(engine,principal,case_id,body):
    if not body.confirmed:
        raise RuleError("explicit_confirmation_required")
    # Confirmation is a UI/topic contract, NOT independent proof of human presence.
    # Verified delegated principal, state, scope and idempotency still enforced by service.
    advance(engine,principal,case_id,**body.model_dump(exclude={"confirmed"}))
    return guidance(engine,principal,case_id)

def register(api,engine,identity,invoke):
    from fastapi import Depends
    from backend.intelligence.cases import Principal
    @api.get("/copilot/cases/{case_id}/evidence",operation_id="ReadWasteEvidence")
    def copilot_evidence(case_id:str,principal:Principal=Depends(identity)):
        return invoke(evidence,engine,principal,case_id)
    @api.get("/copilot/cases/{case_id}/guidance",operation_id="ReadTechnicalGuidance")
    def copilot_guidance(case_id:str,principal:Principal=Depends(identity)):
        return invoke(guidance,engine,principal,case_id)
    @api.post("/copilot/cases/{case_id}/guidance",operation_id="AdvanceTechnicalGuidance")
    def copilot_advance(case_id:str,body:ConnectorCommand,principal:Principal=Depends(identity)):
        return invoke(execute,engine,principal,case_id,body)
