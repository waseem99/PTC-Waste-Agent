"""Explicit authenticated workspace and Copilot tool boundary, synthetic mode only."""
from typing import Literal
from datetime import datetime
from fastapi import APIRouter,Header,HTTPException,Depends,Query,Request
from pydantic import BaseModel,Field
from backend.microsoft.identity import IdentityError
from backend.intelligence.cases import read_case,command,manual_case,authorize,Principal
from backend.intelligence.common import RuleError
from backend.agents.service import read as read_agent,advance as advance_agent
from backend.agents import imports, arrival, assisted, supervisor
from backend.dashboard import router as dashboard_router, AgentView, Detail, KPI, CasesPage, EvaluationsPage, serialize
from backend.intelligence import admin
from backend.microsoft import copilot
from backend.intelligence import native_operational as native

class Strict(BaseModel):
    model_config={"extra":"forbid"}

class ConsoleWindow(Strict):
    equipment_id:str=Field(pattern=r"^DEMO-0[1-4]$")
    end:datetime
    focus:Literal["auto"]="auto"

class VerifiedCommand(Strict):
    expected_version:int=Field(ge=1,strict=True)
    command_key:str=Field(min_length=1,max_length=128)
    operation:Literal["assign","start","record_action","submit_review","approve","reject","escalate","resume"]
    owner_oid:str|None=None
    note:str|None=Field(default=None,max_length=2000)
    evidence_ref:str|None=Field(default=None,max_length=256)
    effective_at:datetime|None=None

class AgentTool(Strict):
    expected_version:int=Field(ge=0,strict=True)
    expected_case_version:int=Field(ge=1,strict=True)
    command_key:str=Field(min_length=1,max_length=128)
    operation:Literal["start","choose_defect","answer","ask","escalate","resume"]
    choice:str|None=Field(default=None,max_length=128)
    observation:str|None=Field(default=None,max_length=1000)

class ManualTool(Strict):
    equipment_id:str
    summary:str=Field(min_length=1,max_length=2000)
    command_key:str=Field(min_length=1,max_length=128)

class DraftTool(Strict):
    equipment_id:str
    kind:Literal["target","defect","mapping","schedule"]
    payload:dict

class PublishTool(Strict):
    equipment_id:str

class LibraryTool(Strict):
    equipment_id:str
    manifest:dict

class LibraryTransition(Strict):
    equipment_id:str
    operation:Literal["approve","reject","publish","withdraw"]
    expected_hash:str=Field(min_length=64,max_length=64)
    note:str|None=Field(default=None,max_length=512)

def router(engine,verifier,*,private_dev=False,partial_scope=None):
    api=APIRouter(prefix="/api/v1/verified")
    # Reuse deterministic read handlers only. Never mount demo router here.
    reads={r.name:r.endpoint for r in dashboard_router(engine).routes if "GET" in r.methods}
    def identity(request:Request,authorization:str|None=Header(default=None)):
        if len(request.headers.getlist("authorization"))!=1:
            raise HTTPException(401,detail={"code":"invalid_token"})
        try:
            p=verifier.authenticate(authorization)
            if partial_scope is not None:
                p=Principal(p.actor,p.role,p.equipment_ids & partial_scope.equipment_ids)
            return p
        except IdentityError as exc:
            raise HTTPException(403 if str(exc)=="forbidden" else 401,detail={"code":str(exc)}) from None
    def fail(exc):
        code=str(exc)
        raise HTTPException(403 if code=="forbidden" else 404 if code in {"unknown_case","unknown_equipment","unknown_import"} else 409 if code in {"version_conflict","idempotency_conflict","invalid_transition"} else 422,detail={"code":code}) from None
    def scoped(p,equipment):
        authorize(p,equipment,{"manager","operator","reviewer"})
    def legacy_scope(p,equipment):
        scoped(p,equipment)
        if native.bounds(engine,{equipment}):
            raise RuleError("native_evidence_required")
    def legacy_case(p,case_id):
        row=read_case(engine,p,case_id)
        legacy_scope(p,row["equipment_id"])
        return row
    def call(p,equipment,name,*args):
        try:
            legacy_scope(p,equipment)
            return reads[name](equipment,*args)
        except RuleError as exc:
            fail(exc)
    console = not private_dev and partial_scope is None and arrival.enabled(engine)
    if console:
        @api.get("/studio/shift")
        def scoped_shift(body:ConsoleWindow=Query(),p=Depends(identity)):
            try:
                legacy_scope(p,body.equipment_id)
                review=supervisor.Review(**body.model_dump(),role=p.role)
                return supervisor.plan(engine,p,review,console=True)
            except RuleError as exc:
                fail(exc)

        @api.post("/studio/investigate")
        def scoped_question(body:assisted.ScopedTurn,p=Depends(identity)):
            try:
                legacy_scope(p,body.equipment_id)
                return assisted.investigate(engine,p,body,verified=True)
            except RuleError as exc:
                fail(exc)

    @api.get("/me",operation_id="GetIdentity")
    def me(p=Depends(identity)):
        return {"actor":p.actor,"role":p.role,"equipment_ids":sorted(p.equipment_ids),"mode":"partial-scope-review" if partial_scope is not None else "private-dev" if private_dev else "synthetic-auth-sandbox"}
    @api.get("/workspace")
    def workspace(p=Depends(identity)):
        owners=[{"oid":oid,"actor":verifier.tenant+":"+oid,"equipment_ids":sorted(grant.equipment_ids & p.equipment_ids)}
            for oid,grant in verifier.grants.items() if partial_scope is None and p.role=="manager" and grant.role in {"manager","operator"} and grant.equipment_ids & p.equipment_ids]
        return {"mode":"partial-scope-review" if partial_scope is not None else "private-dev" if private_dev else "synthetic",**({"operator_rehearsal":True} if console else {}),"authenticated":True,"role":p.role,"actors":{p.role:p.actor},"owners":owners,"write_enabled":not private_dev and partial_scope is None}
    @api.get("/equipment")
    def equipment(p=Depends(identity)):
        rows=[row for row in reads["equipment"]() if row["id"] in p.equipment_ids]
        ranges=native.bounds(engine,{row["id"] for row in rows})
        return [dict(row,first_report=ranges[row["id"]][0],last_report=ranges[row["id"]][1],native_available=True)
                if row["id"] in ranges else dict(row,native_available=True) if partial_scope is not None else row for row in rows]
    @api.get("/native/evidence",operation_id="ReadNativeDashboardEvidence")
    def native_dashboard(equipment_id:str,start:datetime,end:datetime,p=Depends(identity)):
        try:
            return native.evidence(engine,p,equipment_id,start,end,partial_scope=partial_scope)
        except RuleError as exc:
            fail(exc)
    @api.get("/copilot/native-evidence",operation_id="ReadNativeWasteEvidence")
    def native_copilot(equipment_id:str,start:datetime,end:datetime,p=Depends(identity)):
        try:
            return native.evidence(engine,p,equipment_id,start,end,model=True,partial_scope=partial_scope)
        except RuleError as exc:
            fail(exc)
    @api.get("/kpis",response_model=KPI,operation_id="ReadWasteEvidence")
    def kpis(equipment_id:str,start:datetime,end:datetime,p=Depends(identity)):
        return call(p,equipment_id,"kpis",start,end)
    @api.get("/trends")
    def trends(equipment_id:str,start:datetime,end:datetime,p=Depends(identity)):
        return call(p,equipment_id,"trends",start,end)
    @api.get("/pareto")
    def pareto(equipment_id:str,start:datetime,end:datetime,p=Depends(identity)):
        return call(p,equipment_id,"pareto",start,end)
    @api.get("/data-status")
    def data_status(equipment_id:str,p=Depends(identity)):
        return call(p,equipment_id,"data_status")
    @api.get("/quality")
    def quality(equipment_id:str,start:datetime,end:datetime,p=Depends(identity)):
        return call(p,equipment_id,"quality",start,end)
    @api.get("/analytics")
    def analytics(equipment_id:str,start:datetime,end:datetime,defect_id:str|None=None,horizon:int=Query(14,ge=1,le=30),reduction:float=Query(20,ge=0,le=100),p=Depends(identity)):
        return call(p,equipment_id,"advanced",start,end,defect_id,horizon,reduction)
    @api.get("/analytics/action-outcomes")
    def outcomes(equipment_id:str,p=Depends(identity)):
        return call(p,equipment_id,"outcomes")
    @api.get("/cases",response_model=CasesPage,operation_id="ListDashboardInvestigations")
    def cases(equipment_id:str,status:str|None=None,offset:int=Query(0,ge=0),limit:int=Query(25,ge=1,le=100),p=Depends(identity)):
        return call(p,equipment_id,"cases",status,offset,limit)
    @api.get("/evaluations",response_model=EvaluationsPage)
    def evaluations(equipment_id:str,start:datetime,end:datetime,offset:int=Query(0,ge=0),limit:int=Query(25,ge=1,le=100),p=Depends(identity)):
        return call(p,equipment_id,"evaluations",start,end,offset,limit)
    @api.get("/cases/{case_id}",response_model=Detail,operation_id="ReadInvestigation")
    def case(case_id:str,p=Depends(identity)):
        try:
            legacy_case(p,case_id)
            return reads["detail"](case_id)
        except RuleError as exc:
            fail(exc)
    @api.post("/cases",operation_id="CreateInvestigation")
    def create(body:ManualTool,p=Depends(identity)):
        try:
            scoped(p,body.equipment_id)
            if native.bounds(engine,{body.equipment_id}):
                raise RuleError("native_evidence_read_only")
            return {"case_id":manual_case(engine,p,body.equipment_id,body.command_key,body.summary)}
        except RuleError as exc:
            fail(exc)
    @api.post("/cases/{case_id}/commands",operation_id="ApplyHumanCaseCommand")
    def mutate(case_id:str,body:VerifiedCommand,p=Depends(identity)):
        try:
            row=legacy_case(p,case_id)
            owner=verifier.owner(body.owner_oid,row["equipment_id"]) if body.owner_oid else None
            return command(engine,p,case_id,owner=owner,**body.model_dump(exclude={"owner_oid"}))
        except IdentityError:
            raise HTTPException(403,detail={"code":"forbidden"}) from None
        except RuleError as exc:
            fail(exc)
    @api.get("/cases/{case_id}/agent",response_model=AgentView,operation_id="ReadDashboardAgentContext")
    def agent(case_id:str,p=Depends(identity)):
        try:
            legacy_case(p,case_id)
            return read_agent(engine,p,case_id)
        except RuleError as exc:
            fail(exc)
    @api.post("/cases/{case_id}/agent/commands",response_model=AgentView,operation_id="AdvanceDashboardGuidance")
    def agent_command(case_id:str,body:AgentTool,p=Depends(identity)):
        try:
            legacy_case(p,case_id)
            return advance_agent(engine,p,case_id,**body.model_dump())
        except RuleError as exc:
            fail(exc)
    @api.get("/copilot/cases",operation_id="ListInvestigations")
    def copilot_cases(equipment_id:str,offset:int=Query(0,ge=0),limit:int=Query(25,ge=1,le=100),p=Depends(identity)):
        page=call(p,equipment_id,"cases",None,offset,limit)
        return dict(page,items=[{k:row[k] for k in ("id","status","row_version","metric","defect_id","origin")} for row in page["items"]])
    @api.get("/copilot/cases/{case_id}/guidance",response_model=copilot.Guidance,operation_id="ReadAgentContext")
    def copilot_guidance(case_id:str,p=Depends(identity)):
        try:
            legacy_case(p,case_id)
            return copilot.guidance(engine,p,case_id)
        except RuleError as exc:
            fail(exc)
    @api.post("/copilot/cases/{case_id}/guidance",response_model=copilot.Guidance,operation_id="AdvanceApprovedGuidance")
    def copilot_advance(case_id:str,body:copilot.CopilotCommand,p=Depends(identity)):
        try:
            legacy_case(p,case_id)
            return copilot.execute(engine,p,case_id,body)
        except RuleError as exc:
            fail(exc)
    @api.get("/admin/configuration")
    def configuration(equipment_id:str,p=Depends(identity)):
        try:
            legacy_scope(p,equipment_id)
            return {k:[serialize(x) for x in rows] for k,rows in admin.listing(engine,p,equipment_id).items()}
        except RuleError as exc:
            fail(exc)
    @api.post("/admin/drafts")
    def draft(body:DraftTool,p=Depends(identity)):
        try:
            legacy_scope(p,body.equipment_id)
            return {"id":admin.draft(engine,p,body.equipment_id,body.kind,body.payload)}
        except RuleError as exc:
            fail(exc)
    @api.post("/admin/drafts/{config_id}/publish")
    def publish(config_id:str,body:PublishTool,p=Depends(identity)):
        try:
            legacy_scope(p,body.equipment_id)
            # A legacy synthetic procedure draft must not bypass independent review.
            rows=admin.listing(engine,p,body.equipment_id)["versions"]
            if any(x["id"]==config_id and x["kind"]=="procedure" for x in rows):
                raise RuleError("independent_review_required")
            return {"id":admin.publish(engine,p,body.equipment_id,config_id)}
        except RuleError as exc:
            fail(exc)
    @api.get("/library/imports")
    def library(equipment_id:str,p=Depends(identity)):
        try:
            legacy_scope(p,equipment_id)
            return [serialize(x) for x in imports.listing(engine,p,equipment_id)]
        except RuleError as exc:
            fail(exc)
    @api.post("/library/imports")
    def submit(body:LibraryTool,p=Depends(identity)):
        try:
            legacy_scope(p,body.equipment_id)
            return serialize(imports.submit(engine,p,body.equipment_id,body.manifest))
        except RuleError as exc:
            fail(exc)
    @api.post("/library/imports/{import_id}/commands")
    def review(import_id:str,body:LibraryTransition,p=Depends(identity)):
        try:
            legacy_scope(p,body.equipment_id)
            return serialize(imports.transition(engine,p,body.equipment_id,import_id,body.operation,body.expected_hash,body.note))
        except RuleError as exc:
            fail(exc)
    if private_dev:
        # Staging reads only: no domain mutations, no synthetic procedure guidance.
        blocked={"/api/v1/verified/cases/{case_id}/agent","/api/v1/verified/copilot/cases/{case_id}/guidance"}
        api.routes[:]=[route for route in api.routes if "GET" in route.methods and route.path not in blocked]
    if partial_scope is not None:
        # No legacy analytics, case, library or mutation surface in this review profile.
        allowed={"/api/v1/verified/"+x for x in ("me","workspace","equipment","native/evidence","copilot/native-evidence")}
        api.routes[:]=[route for route in api.routes if route.methods=={"GET"} and route.path in allowed]
    return api
