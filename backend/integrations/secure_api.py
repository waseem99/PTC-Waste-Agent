"""Authenticated synthetic adapter; no caller-selected persona or scope."""
from datetime import datetime
from typing import Literal
from fastapi import APIRouter,Depends,Header,HTTPException
from pydantic import BaseModel,Field
from sqlalchemy import select
from backend.integrations.identity import AuthError
from backend.intelligence.common import reflected,RuleError
from backend.intelligence.cases import Principal,command,read_case,manual_case
from backend.intelligence.kpis import waste_kpis
from backend.agents.service import read,advance
from backend.integrations import copilot,library_api

class CaseCommand(BaseModel):
    expected_version:int=Field(ge=1,strict=True)
    command_key:str=Field(min_length=1,max_length=128)
    operation:Literal["assign","start","record_action","submit_review","approve","reject","escalate","resume"]
    note:str|None=Field(default=None,max_length=2000)
    owner:str|None=Field(default=None,max_length=128)
    evidence_ref:str|None=Field(default=None,max_length=256)
    effective_at:datetime|None=None

class NewCase(BaseModel):
    equipment_id:str
    command_key:str=Field(min_length=1,max_length=128)
    summary:str=Field(min_length=1,max_length=2000)

class AgentCommand(BaseModel):
    expected_version:int=Field(ge=0,strict=True)
    expected_case_version:int=Field(ge=1,strict=True)
    command_key:str=Field(min_length=1,max_length=128)
    operation:Literal["start","choose_defect","answer","ask","escalate","resume"]
    choice:str|None=None
    observation:str|None=Field(default=None,max_length=1000)

def router(engine,verifier):
    api=APIRouter(prefix="/api/v1/secure")
    def identity(authorization:str|None=Header(default=None)):
        try:
            return verifier.authenticate(authorization)
        except AuthError as exc:
            raise HTTPException(403 if str(exc)=="forbidden" else 401,detail=str(exc)) from None
    def invoke(fn,*args,**kwargs):
        try:
            return fn(*args,**kwargs)
        except RuleError as exc:
            raise HTTPException(403 if str(exc)=="forbidden" else 404 if str(exc)=="unknown_case" else 409 if str(exc) in {"version_conflict","idempotency_conflict"} else 422,detail=str(exc)) from None
    def scoped(principal,equipment):
        if equipment not in principal.equipment_ids:
            raise HTTPException(403,detail="forbidden")
    @api.get("/me")
    def me(principal:Principal=Depends(identity)):
        return {"actor":principal.actor,"role":principal.role,"equipment_ids":sorted(principal.equipment_ids),"mode":"secured-synthetic"}
    @api.get("/kpis")
    def kpis(equipment_id:str,start:datetime,end:datetime,principal:Principal=Depends(identity)):
        scoped(principal,equipment_id)
        return invoke(waste_kpis,engine,equipment_id,start,end)
    @api.get("/cases/{case_id}")
    def case(case_id:str,principal:Principal=Depends(identity)):
        return invoke(read_case,engine,principal,case_id)
    @api.post("/cases")
    def create(body:NewCase,principal:Principal=Depends(identity)):
        return {"case_id":invoke(manual_case,engine,principal,body.equipment_id,body.command_key,body.summary)}
    @api.post("/cases/{case_id}/commands")
    def mutate(case_id:str,body:CaseCommand,principal:Principal=Depends(identity)):
        current=invoke(read_case,engine,principal,case_id)
        if body.operation=="assign":
            grant=verifier.grants.get(body.owner)
            if not grant or grant.role not in {"manager","operator"} or current["equipment_id"] not in grant.equipment_ids:
                raise HTTPException(403,detail="invalid_owner_scope")
        return invoke(command,engine,principal,case_id,**body.model_dump())
    @api.get("/cases/{case_id}/agent")
    def guidance(case_id:str,principal:Principal=Depends(identity)):
        return invoke(read,engine,principal,case_id)
    @api.post("/cases/{case_id}/agent/commands")
    def guide(case_id:str,body:AgentCommand,principal:Principal=Depends(identity)):
        return invoke(advance,engine,principal,case_id,**body.model_dump())
    @api.get("/equipment")
    def equipment(principal:Principal=Depends(identity)):
        with engine.connect() as conn:
            e=reflected(conn,"equipment")["equipment"]
            return [dict(row) for row in conn.execute(select(e).where(e.c.id.in_(principal.equipment_ids))).mappings()]
    copilot.register(api,engine,identity,invoke)
    library_api.register(api,engine,identity,invoke)
    return api
