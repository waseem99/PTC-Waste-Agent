"""Narrow model-facing projection; never expose operator free text or historical instructions."""
from typing import Literal
from pydantic import BaseModel, Field, StrictBool
from backend.agents.service import read,advance
from backend.intelligence.common import RuleError
from backend.dashboard import AgentChoice

class CopilotCommand(BaseModel):
    model_config={"extra":"forbid"}
    expected_version:int=Field(ge=0,strict=True)
    expected_case_version:int=Field(ge=1,strict=True)
    command_key:str=Field(min_length=1,max_length=128)
    operation:Literal["start","choose_defect","answer","ask","escalate","resume"]
    confirmed:StrictBool
    choice:str|None=Field(default=None,max_length=128)
    observation:str|None=Field(default=None,max_length=1000)

class Guidance(BaseModel):
    mode:Literal["synthetic"]
    case_id:str
    case_version:int
    case_status:str
    version:int
    state:str
    blocked_reason:str|None
    procedure_id:str|None
    defect_id:str|None
    current_prompt:str|None
    choices:list[AgentChoice]
    recommendation:str|None

def projection(view):
    # Only current, structured, approved synthetic step content. No transcript, title,
    # arbitrary observation, case summary or historical instructions in the model context.
    prompt=None
    choices=[]
    recommendation=None
    if view["case_status"]=="investigating":
        if view["blocked_reason"] or view["state"]=="needs_human":
            prompt="Human assistance required. Do not infer or continue guidance."
        elif view["state"]=="choose_defect":
            if view["choices"]:
                prompt="Select an observed defect; do not infer root cause."
                choices=view["choices"]
            else:
                prompt="No approved synthetic procedure available. Request human assistance."
        elif view["state"] in {"question","recommendation"}:
            last=next((m for m in reversed(view["messages"]) if m["speaker"]=="technical"
                and m["metadata"].get("procedure_id")==view["procedure_id"]
                and m["metadata"].get("step_key")==view["step_key"]
                and m["metadata"].get("kind") in {"question","recommendation"}),None)
            if last and (view["choices"] or view["recommendation"]):
                prompt=last["text"]
                choices=view["choices"]
                recommendation=view["recommendation"]
    fields={k:view[k] for k in ("mode","case_id","case_version","case_status","version","state","blocked_reason","procedure_id","defect_id")}
    return dict(fields,current_prompt=prompt,choices=choices,recommendation=recommendation)

def guidance(engine,principal,case_id):
    return projection(read(engine,principal,case_id))

def execute(engine,principal,case_id,body):
    # Explicit UX acknowledgment, not independent proof of human presence.
    if not body.confirmed:
        raise RuleError("explicit_confirmation_required")
    advance(engine,principal,case_id,**body.model_dump(exclude={"confirmed"}))
    return guidance(engine,principal,case_id)
