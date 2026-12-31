"""Synthetic dashboard read contracts and explicitly opt-in local demo commands."""
import os
import re
from backend.ingestion.fleet import PROFILES
from datetime import datetime, timezone, timedelta
from decimal import Decimal
import json
from typing import Literal
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from backend.intelligence.common import reflected, window, RuleError, guard, begin_read
from backend.intelligence.kpis import summarize
from backend.intelligence.cases import Principal, command, manual_case
from backend.intelligence.targets import publish_target, scan_report_windows
from backend.agents.service import read as read_agent, advance as advance_agent
from backend.intelligence.quality import quality_metrics
from backend.intelligence.advanced import analytics, action_outcomes
from backend.intelligence import admin
from backend.agents import studio, supervisor, general, coordination, shift_model as provider_model
from fastapi.responses import Response
from backend.intelligence.verification import evidence_candidates

class Report(BaseModel):
    report_id: str
    source_id: str
    starts_at: datetime
    ends_at: datetime
    production: int
    waste: int
    reported_rate: Decimal | None
    computed_rate: Decimal | None
    reported_minus_computed: Decimal | None
    tag_total: int | None
    tag_minus_waste: int | None
    tags_available: bool

class Pareto(BaseModel):
    defect_id: str
    quantity: int
    share_of_tag_counts: Decimal | None
    cumulative_share: Decimal | None
    tagged_count_per_production_percent: Decimal | None

class KPI(BaseModel):
    mode: Literal["synthetic"] = "synthetic"
    definition: str
    equipment_id: str
    starts_at: datetime
    ends_at: datetime
    complete: bool
    valid_counts: bool
    zero_window: bool
    production: int | None
    waste: int | None
    waste_percent: Decimal | None
    tags_complete: bool
    pareto: list[Pareto] | None
    warnings: list[str]
    reports: list[Report]
    source_ids: list[str]
    report_ids: list[str]

class Equipment(BaseModel):
    id: str
    code: str
    name: str
    first_report: datetime | None
    last_report: datetime | None

class Case(BaseModel):
    id: str
    equipment_id: str
    status: str
    owner: str | None
    row_version: int
    created_at: datetime
    origin: str
    summary: str
    metric: str | None
    defect_id: str | None
    severity: str | None
    starts_at: datetime | None
    ends_at: datetime | None
    recurrence_of: str | None

class Evaluation(BaseModel):
    id: str
    case_id: str | None
    metric: str
    defect_id: str | None
    target_version: int
    threshold: Decimal
    starts_at: datetime
    ends_at: datetime
    evaluated_at: datetime
    status: str
    reason: str
    severity: str | None
    value: Decimal | None
    numerator: int | None
    denominator: int | None
    source_ids: list[str]
    report_ids: list[str]

class CasesPage(BaseModel):
    items: list[Case]
    total: int
    offset: int
    limit: int

class EvaluationsPage(BaseModel):
    items: list[Evaluation]
    total: int
    offset: int
    limit: int

class Detail(BaseModel):
    case: Case
    evidence: list[dict]
    audit: list[dict]
    actions: list[dict]
    reviews: list[dict]
    evaluations: list[Evaluation]
    verifications: list[dict] = Field(default_factory=list)
    verification_candidates: list[dict] = Field(default_factory=list)

class Command(BaseModel):
    role: Literal["manager", "operator", "reviewer"]
    expected_version: int = Field(ge=1, strict=True)
    command_key: str = Field(min_length=1,max_length=128)
    operation: Literal["assign","start","record_action","submit_review","approve","reject","escalate","resume"]
    note: str | None = Field(default=None,max_length=2000)
    owner: Literal["demo-operator","demo-manager"] | None = None
    evidence_ref: str | None = Field(default=None,max_length=256)
    effective_at: datetime | None = None

class Manual(BaseModel):
    equipment_id: str
    role: Literal["manager","operator"]
    command_key: str = Field(min_length=1,max_length=128)
    summary: str = Field(min_length=1,max_length=2000)

class AgentCommand(BaseModel):
    role: Literal["manager","operator"]
    expected_version: int = Field(ge=0,strict=True)
    expected_case_version: int = Field(ge=1,strict=True)
    command_key: str = Field(min_length=1,max_length=128)
    operation: Literal["start","choose_defect","answer","ask","escalate","resume"]
    choice: str | None = Field(default=None,max_length=128)
    observation: str | None = Field(default=None,max_length=1000)

class AgentMessage(BaseModel):
    sequence: int
    speaker: Literal["waste","technical","human"]
    text: str
    metadata: dict

class AgentChoice(BaseModel):
    id: str
    label: str

class AgentView(BaseModel):
    mode: Literal["synthetic"]
    case_id: str
    case_version: int
    case_status: str
    session_id: str | None
    version: int
    state: str
    blocked_reason: str | None = None
    procedure_id: str | None
    defect_id: str | None
    step_key: str | None
    choices: list[AgentChoice]
    recommendation: str | None
    messages: list[AgentMessage]

class ConfigDraft(BaseModel):
    equipment_id: str
    role: Literal["manager","operator","reviewer"]
    kind: Literal["target","defect","mapping","procedure","schedule"]
    payload: dict

class ConfigPublish(BaseModel):
    equipment_id: str
    role: Literal["manager","operator","reviewer"]

class Scan(BaseModel):
    equipment_id: str

STATUSES = {"open","investigating","action_recorded","awaiting_verification","escalated","closed"}
ACTORS = {"manager":"demo-manager","operator":"demo-operator","reviewer":"demo-reviewer"}

def serialize(row):
    """Stored naive dates represent UTC; always expose explicit UTC."""
    return {k: v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v for k,v in dict(row).items()}

def fail(exc):
    code = str(exc)
    status = 403 if code == "forbidden" else 404 if code in {"unknown_case","unknown_equipment"} else 409 if code in {"version_conflict","idempotency_conflict","invalid_transition"} else 422
    raise HTTPException(status_code=status,detail={"code":code}) from None

def principal(role,equipment_id):
    return Principal(ACTORS[role],role,frozenset({equipment_id}))

DEMO_WRITE_ORIGINS = (
    "http://127.0.0.1:8000", "http://localhost:8000",
    "http://127.0.0.1:5173", "http://localhost:5173",
)

def write_gate(request):
    if os.getenv("DEMO_WRITE_ENABLED") != "1":
        raise HTTPException(403,detail={"code":"demo_writes_disabled"})
    # Not production authentication: deliberately local-only synthetic mode.
    if request.headers.get("X-Demo-Command") != "synthetic-only":
        raise HTTPException(403,detail={"code":"demo_header_required"})
    origin = request.headers.get("origin")
    if origin not in DEMO_WRITE_ORIGINS:
        raise HTTPException(403,detail={"code":"local_origin_required"})

def router(engine):
    guard(engine)
    api = APIRouter(prefix="/api/v1")

    def known(conn,equipment_id):
        e = reflected(conn,"equipment")["equipment"]
        if conn.execute(select(e.c.id).where(e.c.id==equipment_id)).first() is None:
            raise RuleError("unknown_equipment")

    def case_query(conn):
        t=reflected(conn,"cases","case_context")
        c,x=t["cases"],t["case_context"]
        return select(c,x).join(x,x.c.case_id==c.c.id), c

    def evaluation_query(conn):
        t=reflected(conn,"target_evaluations","target_versions")
        ev,tar=t["target_evaluations"],t["target_versions"]
        return select(ev,tar.c.metric,tar.c.defect_id,tar.c.version.label("target_version"),tar.c.threshold).join(tar,tar.c.id==ev.c.target_id),ev,tar

    def evrow(row):
        d=serialize(row)
        d["source_ids"]=json.loads(d["source_ids"])
        d["report_ids"]=json.loads(d["report_ids"])
        return d

    @api.get("/studio/diagnosis")
    def diagnosis(equipment_id: str, start: datetime, end: datetime, response: Response):
        from backend.intelligence.diagnosis import diagnose
        if engine.dialect.name != "sqlite" or os.getenv("APP_MODE", "synthetic") != "synthetic":
            raise HTTPException(404)
        if equipment_id not in PROFILES:
            raise HTTPException(422, "Unknown training machine")
        response.headers["Cache-Control"] = "no-store"
        try:
            a, b = window(start, end)
            if b-a > timedelta(hours=24):
                raise RuleError("window_too_large")
            with engine.connect() as conn:
                begin_read(conn)
                known(conn, equipment_id)
                return serialize(dict(diagnose(conn, equipment_id, a, b), start=a, end=b))
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/intake")
    def intake(scenario: Literal["complete","missing","recovered","invalid","persistent","sparse"]="complete",
               minutes: Literal["15","60"]="60", machine: str="DEMO-03",
               quality_warning: Decimal=Decimal("4"), quality_critical: Decimal=Decimal("6"),
               stop_warning: int=0, stop_critical: int=1):
        if engine.dialect.name!="sqlite" or os.getenv("APP_MODE","synthetic")!="synthetic":
            raise HTTPException(404)
        from backend.intake.replay import rehearsal
        from backend.intelligence.targets import review_signals
        if machine not in PROFILES:
            raise HTTPException(422, "Unknown training machine")
        result=rehearsal(scenario,int(minutes))
        line=result["lines"][machine]
        periods=line["quarters"] if minutes=="15" else line["hours"]
        windows=[dict(**w,end=w["start"]+timedelta(minutes=int(minutes))) for w in periods]
        try:
            signals=review_signals(machine,windows,quality_warning,quality_critical,stop_warning,stop_critical)
        except RuleError:
            raise HTTPException(422, "Check warning and critical limits") from None
        return dict(**result,signals=signals,machine=machine,minutes=int(minutes))

    # Only the isolated service can opt an authenticated session in.
    @api.get("/reference/available")
    def reference_available():
        return {"enabled":False}

    @api.get("/workspace")
    def workspace():
        enabled = os.getenv("DEMO_WRITE_ENABLED") == "1"
        return {
            "assistant_azure": engine.dialect.name=="sqlite" and bool(provider_model.azure_settings()),
            "operator_home": bool(re.fullmatch(r"[A-Z][A-Z0-9-]{0,11}", os.getenv("DEMO_MACHINE_PREFIX", ""))),
            "mode": "synthetic", "actors": ACTORS, "clock_policy": "historical demo only",
            "write_enabled": enabled, "demo_write_origins": DEMO_WRITE_ORIGINS if enabled else (),
        }

    @api.get("/equipment",response_model=list[Equipment])
    def equipment():
        with engine.connect() as conn:
            t=reflected(conn,"equipment","waste_reports","source_heads")
            e,w,h=t["equipment"],t["waste_reports"],t["source_heads"]
            out=[]
            for row in conn.execute(select(e).order_by(e.c.code)).mappings():
                first,last=conn.execute(select(func.min(w.c.starts_at),func.max(w.c.ends_at)).join(h,h.c.source_id==w.c.source_id).where(w.c.equipment_id==row["id"],h.c.source_kind=="waste")).one()
                name = row["name"]
                prefix = os.getenv("DEMO_MACHINE_PREFIX", "")
                if row["id"] in PROFILES and re.fullmatch(r"[A-Z][A-Z0-9-]{0,11}", prefix):
                    name = prefix + row["id"][-1]
                out.append(serialize(dict(row,name=name,first_report=first,last_report=last)))
            return out

    @api.get("/kpis",response_model=KPI)
    def kpis(equipment_id:str,start:datetime,end:datetime):
        try:
            a,b=window(start,end)
            if b-a>timedelta(days=366):
                raise RuleError("window_too_large")
            with engine.connect() as conn:
                begin_read(conn)
                known(conn,equipment_id)
                d=summarize(conn,equipment_id,a,b)
                d.pop("raw_reports")
                d["reports"]=[serialize(r) for r in d["reports"]]
                return serialize(d)
        except RuleError as exc:
            fail(exc)

    @api.get("/trends",response_model=list[Report])
    def trends(equipment_id:str,start:datetime,end:datetime):
        return kpis(equipment_id,start,end)["reports"]

    @api.get("/pareto",response_model=list[Pareto] | None)
    def pareto(equipment_id:str,start:datetime,end:datetime):
        return kpis(equipment_id,start,end)["pareto"]

    @api.get("/data-status")
    def data_status(equipment_id:str):
        with engine.connect() as conn:
            try:
                known(conn,equipment_id)
            except RuleError as exc:
                fail(exc)
            t=reflected(conn,"waste_reports","source_heads","source_versions","ingestion_runs","ingestion_attempts")
            w,h,v,r,a=(t[k] for k in ("waste_reports","source_heads","source_versions","ingestion_runs","ingestion_attempts"))
            active=conn.execute(select(h.c.external_key,v.c.id,v.c.revision,r.c.finished_at,func.max(w.c.ends_at).label("last_report")).select_from(w.join(h,h.c.source_id==w.c.source_id).join(v,v.c.id==h.c.source_id).join(r,r.c.id==v.c.run_id)).where(w.c.equipment_id==equipment_id,h.c.source_kind=="waste").group_by(h.c.external_key,v.c.id,v.c.revision,r.c.finished_at)).mappings()
            sources=[]
            for row in active:
                latest=conn.execute(select(r.c.status,r.c.finished_at).join(a,a.c.run_id==r.c.id).where(r.c.source_kind=="waste",a.c.external_key==row["external_key"]).order_by(r.c.started_at.desc(),r.c.id.desc()).limit(1)).mappings().first()
                sources.append(dict(serialize(row),latest_attempt=serialize(latest) if latest else None))
            return {"mode":"synthetic","sources":sources,"live":False}

    @api.get("/cases",response_model=CasesPage)
    def cases(equipment_id:str,status:str|None=None,offset:int=Query(0,ge=0),limit:int=Query(25,ge=1,le=100)):
        if status is not None and status not in STATUSES:
            fail(RuleError("invalid_status"))
        with engine.connect() as conn:
            try:
                known(conn,equipment_id)
            except RuleError as exc:
                fail(exc)
            q,c=case_query(conn)
            q=q.where(c.c.equipment_id==equipment_id)
            if status:
                q=q.where(c.c.status==status)
            total=conn.execute(select(func.count()).select_from(q.subquery())).scalar_one()
            items=[serialize(x) for x in conn.execute(q.order_by(c.c.created_at.desc(),c.c.id).offset(offset).limit(limit)).mappings()]
            return dict(items=items,total=total,offset=offset,limit=limit)

    @api.get("/evaluations",response_model=EvaluationsPage)
    def evaluations(equipment_id:str,start:datetime,end:datetime,offset:int=Query(0,ge=0),limit:int=Query(25,ge=1,le=100)):
        try:
            a,b=window(start,end)
            with engine.connect() as conn:
                known(conn,equipment_id)
                q,ev,tar=evaluation_query(conn)
                q=q.where(tar.c.equipment_id==equipment_id,ev.c.starts_at>=a,ev.c.ends_at<=b)
                total=conn.execute(select(func.count()).select_from(q.subquery())).scalar_one()
                items=[evrow(x) for x in conn.execute(q.order_by(ev.c.evaluated_at.desc(),ev.c.id).offset(offset).limit(limit)).mappings()]
                return dict(items=items,total=total,offset=offset,limit=limit)
        except RuleError as exc:
            fail(exc)

    @api.get("/cases/{case_id}",response_model=Detail)
    def detail(case_id:str):
        with engine.connect() as conn:
            begin_read(conn)
            q,c=case_query(conn)
            row=conn.execute(q.where(c.c.id==case_id)).mappings().first()
            if row is None:
                fail(RuleError("unknown_case"))
            t=reflected(conn,"case_evidence","metric_snapshots","audit_events","corrective_actions","case_reviews","action_verifications")
            link,snap=t["case_evidence"],t["metric_snapshots"]
            evidence=[serialize(x) for x in conn.execute(select(snap,link.c.kind).join(link,link.c.snapshot_id==snap.c.id).where(link.c.case_id==case_id).order_by(snap.c.starts_at,snap.c.id)).mappings()]
            def history(name):
                tab=t[name]
                return [serialize(x) for x in conn.execute(select(tab).where(tab.c.case_id==case_id).order_by(tab.c.created_at,tab.c.id)).mappings()]
            q,ev,_=evaluation_query(conn)
            actions=history("corrective_actions")
            # Keep UTC storage values for deterministic comparisons.
            a=t["corrective_actions"]
            latest=conn.execute(select(a).where(a.c.case_id==case_id).order_by(a.c.created_at.desc(),a.c.id.desc()).limit(1)).mappings().first()
            candidates=[serialize(x) for x in evidence_candidates(conn,row,latest)] if row["status"]=="awaiting_verification" else []
            events=history("audit_events")
            measured=history("action_verifications")
            for event in events:
                if event["event_type"]=="operational_verification":
                    measured.append(dict(**json.loads(event["detail"]),created_at=event["created_at"]))
            return dict(case=serialize(row),evidence=evidence,audit=events,actions=actions,
                verifications=measured,verification_candidates=candidates,
                reviews=history("case_reviews"),evaluations=[evrow(x) for x in conn.execute(q.where(ev.c.case_id==case_id).order_by(ev.c.evaluated_at,ev.c.id)).mappings()])

    @api.post("/demo/scan")
    def scan(body:Scan,request:Request):
        write_gate(request)
        # Fixed invented rule. A historical clock is intentionally not the current time.
        try:
            with engine.connect() as conn:
                known(conn,body.equipment_id)
                t=reflected(conn,"target_versions")
                tar=t["target_versions"]
                has=conn.execute(select(tar.c.id).where(tar.c.equipment_id==body.equipment_id,tar.c.metric=="waste_percent")).first()
                w=reflected(conn,"waste_reports","source_heads")
                wr,h=w["waste_reports"],w["source_heads"]
                first,last=conn.execute(select(func.min(wr.c.starts_at),func.max(wr.c.ends_at)).join(h,h.c.source_id==wr.c.source_id).where(wr.c.equipment_id==body.equipment_id,h.c.source_kind=="waste")).one()
            if first is None:
                fail(RuleError("no_reports"))
            if not has:
                try:
                    publish_target(engine,principal("manager",body.equipment_id),body.equipment_id,"waste_percent",3,first.replace(tzinfo=timezone.utc))
                except RuleError as exc:
                    if str(exc)!="target_versions_must_advance":
                        raise
            result=scan_report_windows(engine,principal("manager",body.equipment_id),body.equipment_id,as_of=last.replace(tzinfo=timezone.utc),max_age=timedelta(hours=24))
            return {"mode":"synthetic","historical_as_of":last.replace(tzinfo=timezone.utc),"evaluated":len(result),"breaches":sum(x["status"]=="breach" for x in result)}
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/cases")
    def create(body:Manual,request:Request):
        write_gate(request)
        try:
            return {"case_id":manual_case(engine,principal(body.role,body.equipment_id),body.equipment_id,body.command_key,body.summary)}
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/cases/{case_id}/commands")
    def mutate(case_id:str,body:Command,request:Request):
        write_gate(request)
        try:
            with engine.connect() as conn:
                q,c=case_query(conn)
                row=conn.execute(q.where(c.c.id==case_id)).mappings().first()
            if row is None:
                raise RuleError("unknown_case")
            return command(engine,principal(body.role,row["equipment_id"]),case_id,body.expected_version,body.command_key,body.operation,note=body.note,owner=body.owner,evidence_ref=body.evidence_ref,effective_at=body.effective_at)
        except RuleError as exc:
            fail(exc)
    def agent_principal(case_id,role):
        with engine.connect() as conn:
            q,c=case_query(conn)
            row=conn.execute(q.where(c.c.id==case_id)).mappings().first()
        if row is None:
            raise RuleError("unknown_case")
        return principal(role,row["equipment_id"])

    @api.get("/cases/{case_id}/agent",response_model=AgentView)
    def agent_view(case_id:str,role:Literal["manager","operator","reviewer"]="reviewer"):
        try:
            return read_agent(engine,agent_principal(case_id,role),case_id)
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/cases/{case_id}/agent/commands",response_model=AgentView)
    def agent_command(case_id:str,body:AgentCommand,request:Request):
        write_gate(request)
        try:
            args=body.model_dump(exclude={"role"})
            return advance_agent(engine,agent_principal(case_id,body.role),case_id,**args)
        except RuleError as exc:
            fail(exc)

    @api.get("/quality")
    def quality(equipment_id:str,start:datetime,end:datetime,quarter_hours:bool=False):
        try:
            a,b=window(start,end)
            if b-a>timedelta(days=366):
                raise RuleError("window_too_large")
            return quality_metrics(engine,equipment_id,start,end,quarter_hours=quarter_hours)
        except RuleError as exc:
            fail(exc)

    @api.get("/admin/configuration")
    def configuration(equipment_id:str,role:Literal["manager","operator","reviewer"]="reviewer"):
        try:
            return {k:[serialize(x) for x in rows] for k,rows in admin.listing(engine,principal(role,equipment_id),equipment_id).items()}
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/admin/drafts")
    def config_draft(body:ConfigDraft,request:Request):
        write_gate(request)
        try:
            return {"id":admin.draft(engine,principal(body.role,body.equipment_id),body.equipment_id,body.kind,body.payload)}
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/admin/drafts/{config_id}/publish")
    def config_publish(config_id:str,body:ConfigPublish,request:Request):
        write_gate(request)
        try:
            return {"id":admin.publish(engine,principal(body.role,body.equipment_id),body.equipment_id,config_id)}
        except RuleError as exc:
            fail(exc)

    @api.get("/analytics")
    def advanced(equipment_id:str,start:datetime,end:datetime,defect_id:str|None=None,horizon:int=Query(14,ge=1,le=30),reduction:float=Query(20,ge=0,le=100)):
        try:
            result=analytics(engine,equipment_id,start,end,horizon,reduction,defect_id)
            result["points"]=[serialize(x) for x in result["points"]]
            result["monthly"]=[serialize(x) for x in result["monthly"]]
            result["forecast"]["projection"]=[serialize(x) for x in result["forecast"]["projection"]]
            return result
        except RuleError as exc:
            fail(exc)

    @api.get("/analytics/action-outcomes")
    def outcomes(equipment_id:str):
        try:
            result=action_outcomes(engine,equipment_id)
            return dict(result,outcomes=[serialize(x) for x in result["outcomes"]],recurrences=[serialize(x) for x in result["recurrences"]])
        except RuleError as exc:
            fail(exc)

    from backend.agents.factory import Factory, Story

    factory = Factory(engine)

    @api.get("/studio/factory")
    def factory_frame(story: Story, frame: int = Query(ge=1, le=24)):
        try:
            return factory.read(story, frame)
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/open-shift")
    def open_shift_frame(seed: int = Query(ge=1, le=999999), choices: str = Query("", max_length=7, pattern="^[0-8]*$")):
        from backend.agents.open_shift import play
        if engine.dialect.name != "sqlite":
            fail(RuleError("forbidden"))
        try:
            return play(seed, choices)
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/benchmark")
    def shift_benchmark():
        from backend.agents.shift_benchmark import fixed
        if engine.dialect.name != "sqlite":
            fail(RuleError("forbidden"))
        return fixed()

    @api.get("/studio/strategy-lab")
    def strategy_comparison(seed: int = Query(ge=1, le=999999)):
        from backend.agents.strategy_lab import compare
        if engine.dialect.name != "sqlite":
            fail(RuleError("forbidden"))
        return compare(seed)

    @api.get("/studio/strategy-benchmark")
    def strategy_benchmark():
        from backend.agents.strategy_lab import benchmark
        if engine.dialect.name != "sqlite":
            fail(RuleError("forbidden"))
        return benchmark()

    @api.get("/studio/practice")
    def practice(equipment_id:str, role:Literal["manager","operator","reviewer"], story:str, response:str="scripted"):
        from backend.agents import lab
        try:
            return dict(equipment_id=equipment_id,story=story,response=response,frames=lab.play(equipment_id,story,response))
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/imports")
    def import_status(role:Literal["manager","operator","reviewer"]):
        from backend.ingestion import schedule
        try:
            return schedule.monitor(engine,role)
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/team")
    def team_brief(role:Literal["manager","operator","reviewer"]):
        from backend.agents.team import read
        try:
            return read(engine,role)
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/activity")
    def activity(role:Literal["manager","operator","reviewer"]):
        from backend.agents.operations import activity as assess
        try:
            return assess(engine,role)
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/pulse")
    def read_pulse(equipment_id:str,role:Literal["manager","operator","reviewer"]):
        try:
            return studio.view(engine,principal(role,equipment_id),equipment_id,pulse_only=True)
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/shift")
    def shift_read(body:supervisor.Review=Query()):
        if body.model:
            raise HTTPException(403,detail={"code":"explicit_model_request_required"})
        try:
            return supervisor.plan(engine,principal(body.role,body.equipment_id),body)
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/studio/shift")
    def shift_model(body:supervisor.Review,request:Request):
        write_gate(request)
        try:
            return supervisor.plan(engine,principal(body.role,body.equipment_id),body)
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/studio/coordinate")
    def coordinate(body:coordination.Turn,request:Request):
        write_gate(request)
        if engine.dialect.name != "sqlite" or not provider_model.azure_settings():
            fail(RuleError("forbidden"))
        try:
            return coordination.coordinate(engine,body)
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/assistant")
    def assistant_review(body:general.Question,request:Request):
        write_gate(request)
        if engine.dialect.name != "sqlite" or not provider_model.azure_settings():
            fail(RuleError("forbidden"))
        try:
            return general.review(engine,body)
        except RuleError as exc:
            fail(exc)

    from backend.agents import assisted

    @api.post("/demo/studio/investigate")
    def investigate(body:assisted.Turn,request:Request):
        write_gate(request)
        if engine.dialect.name != "sqlite":
            fail(RuleError("forbidden"))
        try:
            return assisted.investigate(engine,principal(body.role,body.equipment_id),body)
        except RuleError as exc:
            fail(exc)

    @api.get("/studio/sample.xlsx")
    def workbook_example(revision:bool=False,guided:bool=False):
        return Response(studio.sample(revision,guided),media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition":"attachment; filename=training-library.xlsx"})

    @api.get("/studio")
    def read_studio(equipment_id:str,role:Literal["manager","operator","reviewer"]):
        try:
            return studio.view(engine,principal(role,equipment_id),equipment_id)
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/studio/revisions")
    def revise_book(body:studio.Revision,request:Request):
        write_gate(request)
        try:
            return {"id":studio.revise(engine,principal(body.role,body.equipment_id),body.equipment_id,body)}
        except RuleError as exc:
            fail(exc)

    @api.post("/demo/studio/steps")
    def studio_step(body:studio.Step,request:Request):
        write_gate(request)
        try:
            return {"id":studio.advance_studio(engine,principal(body.role,body.equipment_id),body.equipment_id,body)}
        except RuleError as exc:
            fail(exc)

    return api
