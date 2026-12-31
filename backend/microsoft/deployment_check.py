"""Non-mutating, redacted private-dev readiness and API smoke checks."""
import argparse
import json
import os
from pathlib import Path
import httpx
from sqlalchemy import text
from backend.microsoft.activation import load,engine
from backend.microsoft.config import settings
from backend.microsoft.activation import identity_matches
from backend.microsoft.orchestrator import private_manifests,readers,silence_transport_logs

INGEST_WRITE={"ingestion_runs","source_versions","source_heads","ingestion_attempts","ingestion_diagnostics",
              "quality_observations","waste_reports","waste_tags","waste_tag_channels","machine_intervals","connector_state","connector_runs",
              "native_source_versions","native_source_heads","native_waste_reports","native_waste_tags","native_machine_intervals","native_defect_catalogue"}
INGEST_UPDATE={"ingestion_runs","source_heads","connector_state","connector_runs","native_source_heads"}
INGEST_READ=INGEST_WRITE|{"equipment","defects","configuration_versions","alembic_version"}
ALL=INGEST_READ|{"source_mappings","schedules","target_versions","metric_snapshots","procedure_versions","procedure_steps","cases",
                "case_evidence","case_responses","corrective_actions","case_reviews","audit_events","target_evaluations","case_context",
                "case_commands","agent_sessions","agent_messages","agent_commands","action_verifications","library_imports"}

def worker_policy(feed):
    facts={"quality":{"quality_observations"},"waste":{"waste_reports","waste_tags","waste_tag_channels"}}
    if feed not in facts:
        raise ValueError("invalid_worker_feed")
    shared={"connector_state","connector_runs","ingestion_runs","source_versions","source_heads",
            "ingestion_attempts","ingestion_diagnostics"}
    # SQLAlchemy reflects the canonical table collection on each transaction.
    # Neither feed can mutate state history, native evidence or the other feed.
    reads={t for t in INGEST_READ if not t.startswith("native_")}
    return reads,shared|facts[feed],INGEST_UPDATE & shared

def permissions(conn,role,*,worker_feed=None):
    if role not in {"api","ingest"}:
        raise ValueError("invalid_role")
    reads,inserts,updates=INGEST_READ,INGEST_WRITE,INGEST_UPDATE
    if worker_feed is not None:
        if role!="ingest":
            raise ValueError("worker_ingest_only")
        reads,inserts,updates=worker_policy(worker_feed)
    # Metadata only: never test permission by attempting writes.
    if conn.execute(text("SELECT IS_ROLEMEMBER('db_owner')")).scalar_one()!=0:
        return False
    for perm in ("CONTROL","ALTER","ALTER ANY USER","ALTER ANY ROLE","CREATE TABLE","INSERT","UPDATE","DELETE"):
        if conn.execute(text("SELECT HAS_PERMS_BY_NAME(DB_NAME(),'DATABASE',:permission)"),{"permission":perm}).scalar_one()!=0:
            return False
    for table in sorted(ALL):
        for perm in ("SELECT","INSERT","UPDATE","DELETE","ALTER","CONTROL"):
            allowed=perm=="SELECT" and (role=="api" or table in reads)
            allowed=allowed or (role=="ingest" and ((perm=="INSERT" and table in inserts) or (perm=="UPDATE" and table in updates)))
            actual=conn.execute(text("SELECT HAS_PERMS_BY_NAME(:object,'OBJECT',:permission)"),{"object":"dbo."+table,"permission":perm}).scalar_one()
            if (allowed and actual!=1) or (not allowed and actual not in {0,None}):
                return False
    return True

def preflight():
    _,_,_,_,role=load()
    silence_transport_logs()
    if role=="api":
        verifier,auth_config=settings()
        identity_matches(verifier,auth_config)
    else:
        with httpx.Client(trust_env=False,timeout=5) as client:
            readers(client,lambda:"not_requested",private_manifests())
    db=engine(role)
    try:
        with db.connect() as conn:
            ok=permissions(conn,role)
            masters=all(conn.execute(text("SELECT COUNT(*) FROM dbo."+table)).scalar_one()>0 for table in ("equipment","defects"))
        return {"status":"ready_for_private_review" if ok and masters else "blocked","permissions_match":ok,"masters_present":masters,"production_authorized":False}
    finally:
        db.dispose()

READ_ONLY_PATHS={"/api/v1/"+p for p in ("auth/config","health")}|{"/api/v1/verified/"+p for p in (
    "me","workspace","equipment","kpis","trends","pareto","data-status","quality","analytics","analytics/action-outcomes",
    "cases","evaluations","cases/{case_id}","copilot/cases","admin/configuration","library/imports","native/evidence","copilot/native-evidence")}

def smoke(client,token,allowed,denied):
    if not isinstance(token,str) or not 1<=len(token)<=16000 or any(c.isspace() for c in token) or not allowed or not denied or allowed==denied:
        raise ValueError("invalid_smoke_inputs")
    def get(path,*,auth=False,params=None):
        return client.get(path,headers={"Authorization":"Bearer "+token} if auth else {},params=params)
    health=get("/api/v1/health")
    workspace=get("/api/v1/verified/workspace",auth=True)
    me=get("/api/v1/verified/me",auth=True)
    deny=get("/api/v1/verified/cases",auth=True,params={"equipment_id":denied})
    allow=get("/api/v1/verified/cases",auth=True,params={"equipment_id":allowed})
    native_params={"equipment_id":allowed,"start":"2020-01-01T00:00:00Z","end":"2020-01-02T00:00:00Z"}
    native_allow=get("/api/v1/verified/copilot/native-evidence",auth=True,params=native_params)
    native_deny=get("/api/v1/verified/copilot/native-evidence",auth=True,params=dict(native_params,equipment_id=denied))
    anon=get("/api/v1/verified/me")
    demo=get("/api/v1/demo-summary")
    schema=get("/openapi.json")
    # Verify the operation inventory; never send a mutation even as a test.
    paths=schema.json().get("paths",{}) if schema.status_code==200 else {}
    ws=workspace.json() if workspace.status_code==200 else {}
    ident=me.json() if me.status_code==200 else {}
    checks={"private_health":health.status_code==200 and health.json().get("mode")=="private-dev",
            "verified_read_only":ws.get("mode")=="private-dev" and ws.get("write_enabled") is False and ws.get("authenticated") is True,
            "equipment_scope":allow.status_code==200 and deny.status_code==403 and allowed in ident.get("equipment_ids",[]) and denied not in ident.get("equipment_ids",[]),
            "native_equipment_scope":native_allow.status_code==200 and native_deny.status_code==403,
            "anonymous_denied":anon.status_code==401,"demo_denied":demo.status_code==404,
            "read_only_contract":set(paths)==READ_ONLY_PATHS and all(set(v)=={"get"} for v in paths.values())}
    return {"status":"passed" if all(checks.values()) else "blocked","checks":checks,"production_authorized":False}

def private_token(path):
    target=Path(path)
    if not target.is_absolute() or target.resolve().is_relative_to(Path.cwd().resolve()):
        raise ValueError("private_token_required")
    with target.open("r") as handle:
        token=handle.read(16001).strip()
    if not token or len(token)>16000:
        raise ValueError("invalid_token")
    return token

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("operation",choices=["preflight","api-smoke"])
    parser.add_argument("--authorized-private-dev",action="store_true")
    args=parser.parse_args()
    try:
        if not args.authorized_private_dev:
            raise ValueError()
        _,_,_,host,_=load()
        if args.operation=="preflight":
            result=preflight()
        else:
            load("api")
            silence_transport_logs()
            with httpx.Client(base_url="https://"+host,timeout=20,trust_env=False,follow_redirects=False) as client:
                result=smoke(client,private_token(os.environ["PRIVATE_DEV_SMOKE_TOKEN_FILE"]),os.environ["PRIVATE_DEV_SMOKE_ALLOWED_EQUIPMENT"],os.environ["PRIVATE_DEV_SMOKE_DENIED_EQUIPMENT"])
    except Exception:
        result={"status":"blocked","reason":"private_preflight_or_smoke_failed","production_authorized":False}
    print(json.dumps(result))
    if result["status"]=="blocked":
        raise SystemExit(1)

if __name__=="__main__":
    main()
