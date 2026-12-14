"""Authenticated integration sandbox. Not the live application or an exposed demo API."""
from typing import Literal
from datetime import datetime
from fastapi import APIRouter,Header,HTTPException
from pydantic import BaseModel,Field
from backend.microsoft.identity import IdentityError
from backend.intelligence.cases import read_case,command
from backend.intelligence.common import RuleError

class VerifiedCommand(BaseModel):
    expected_version:int=Field(ge=1,strict=True)
    command_key:str=Field(min_length=1,max_length=128)
    operation:Literal["assign","start","record_action","submit_review","approve","reject","escalate","resume"]
    owner_oid:str|None=None
    note:str|None=Field(default=None,max_length=2000)
    evidence_ref:str|None=Field(default=None,max_length=256)
    effective_at:datetime|None=None
    model_config={"extra":"forbid"}

def router(engine,verifier):
    api=APIRouter(prefix="/api/v1/verified")
    def identity(header):
        try:
            return verifier.authenticate(header)
        except IdentityError as exc:
            raise HTTPException(403 if str(exc)=="forbidden" else 401,detail={"code":str(exc)}) from None
    def fail(exc):
        code=str(exc)
        raise HTTPException(403 if code=="forbidden" else 404 if code=="unknown_case" else 409 if code in {"version_conflict","idempotency_conflict","invalid_transition"} else 422,detail={"code":code}) from None
    @api.get("/me")
    def me(authorization:str|None=Header(default=None)):
        p=identity(authorization)
        return {"actor":p.actor,"role":p.role,"equipment_ids":sorted(p.equipment_ids),"mode":"synthetic-auth-sandbox"}

    @api.get("/cases/{case_id}")
    def case(case_id:str,authorization:str|None=Header(default=None)):
        try:
            return read_case(engine,identity(authorization),case_id)
        except RuleError as exc:
            fail(exc)

    @api.post("/cases/{case_id}/commands")
    def mutate(case_id:str,body:VerifiedCommand,authorization:str|None=Header(default=None)):
        p=identity(authorization)
        try:
            case=read_case(engine,p,case_id)
            owner=verifier.owner(body.owner_oid,case["equipment_id"]) if body.owner_oid else None
            args=body.model_dump(exclude={"owner_oid"})
            return command(engine,p,case_id,owner=owner,**args)
        except IdentityError:
            raise HTTPException(403,detail={"code":"forbidden"}) from None
        except RuleError as exc:
            fail(exc)
    return api
