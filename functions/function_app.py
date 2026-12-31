import azure.functions as func
import logging
import os
import json
import sys
from pathlib import Path
from importlib import metadata

# Set in the custom image at build time. No environment setting can lift its hold.
CUSTOM_REVIEW_ONLY = False

app=func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)
# Present only in the immutable managed-code review ZIP. It is never shipped in
# the existing custom-container candidate. Presence blocks all polling modes.
REVIEW_MARKER=Path(__file__).with_name("managed-review.json")


def review_disabled():
    return (os.getenv("APP_MODE")=="disabled" and os.getenv("CONNECTOR_MODE")=="disabled"
            and os.getenv("AzureWebJobs.poll.Disabled")=="true")


def runtime_probe():
    """Local-only platform probe: never requests a token, opens SQL or calls Graph."""
    driver=False
    try:
        import pyodbc
        driver="ODBC Driver 18 for SQL Server" in pyodbc.drivers()
    except Exception:
        pass
    package_versions=False
    try:
        root=REVIEW_MARKER.parent
        vendor=(root/".python_packages/lib/site-packages").resolve()
        required=dict(line.strip().split("==",1) for line in
                      (root/"requirements.txt").read_text().splitlines() if line.strip())
        package_versions=bool(required) and all(
            metadata.version(name)==version and
            Path(metadata.distribution(name).locate_file("")).resolve().is_relative_to(vendor)
            for name,version in required.items())
    except Exception:
        pass
    return {"driver18":driver,"runtime_compatible":sys.platform=="linux" and sys.version_info[:2]==(3,12),
            "exact_python_dependencies":package_versions}


def review_health():
    # Even if every local probe passes, this package can never report live-ready.
    checks=runtime_probe()
    return func.HttpResponse(json.dumps({
        "status":"review_only" if review_disabled() else "blocked",
        "checks":checks,"live_azure_validated":False,"deployment_authorized":False,
        "production_authorized":False}),mimetype="application/json",status_code=503)

def run_poll():
    if CUSTOM_REVIEW_ONLY:
        return {"status":"disabled","mode":"not_live"}
    if REVIEW_MARKER.exists() or REVIEW_MARKER.is_symlink():
        if not review_disabled():
            raise RuntimeError("Managed review package cannot activate polling")
        return {"status":"disabled","mode":"managed_code_review_only"}
    if os.getenv("CONNECTOR_CADENCE_FIXTURES") and (os.getenv("CONNECTOR_MODE")!="mock" or os.getenv("APP_MODE","synthetic")!="synthetic"):
        raise RuntimeError("Source cadence review is restricted to synthetic mock polling")
    if os.getenv("CONNECTOR_MODE")=="private-dev":
        from backend.microsoft.orchestrator import private_poll
        return private_poll()
    if os.getenv("CONNECTOR_MODE")!="mock":
        return {"status":"disabled","mode":"not_live"}
    if os.getenv("APP_MODE","synthetic")!="synthetic":
        raise RuntimeError("Mock polling is restricted to synthetic mode")
    from backend.db import build_engine
    from backend.microsoft.mock import FixtureReader
    from backend.microsoft.pipeline import sync
    engine=build_engine()
    try:
        if os.getenv("CONNECTOR_CADENCE_FIXTURES"):
            from datetime import datetime, timezone
            from backend.ingestion.source_cadence import SourceCadences
            from backend.microsoft.cadence_review import tick
            fixtures=json.loads(os.environ["CONNECTOR_CADENCE_FIXTURES"])
            if not isinstance(fixtures,dict) or not fixtures or set(fixtures)-{"waste","quality","states"}:
                raise RuntimeError("Invalid cadence review fixtures")
            readers=[]
            for kind,path in sorted(fixtures.items()):
                reader=FixtureReader(path,alias=kind)
                if {s["kind"] for s in reader.source.items.values()}!={kind}:
                    raise RuntimeError("Source kind mismatch")
                readers.append(reader)
            policy=SourceCadences.from_dict(json.loads(os.environ["CONNECTOR_SOURCE_CADENCES"])) if os.getenv("CONNECTOR_SOURCE_CADENCES") else SourceCadences()
            return tick(engine,readers,cadences=policy,now=datetime.now(timezone.utc))
        result=sync(engine,FixtureReader(os.environ["CONNECTOR_FIXTURE_DIR"]))
        return {"status":result["status"],"mode":"synthetic"}
    finally:
        engine.dispose()

@app.route(route="foundation-health",methods=["GET"])
def foundation_health(req:func.HttpRequest)->func.HttpResponse:
    if CUSTOM_REVIEW_ONLY:
        return func.HttpResponse('{"status":"disabled","mode":"not_live"}',mimetype="application/json",status_code=503)
    if REVIEW_MARKER.exists() or REVIEW_MARKER.is_symlink():
        return review_health()
    if os.getenv("CONNECTOR_MODE")=="private-dev":
        from backend.microsoft.orchestrator import private_health
        try:
            result=private_health()
            return func.HttpResponse(json.dumps(result),mimetype="application/json",status_code=503 if result["alert"] else 200)
        except Exception:
            return func.HttpResponse('{"status":"blocked"}',mimetype="application/json",status_code=503)
    if os.getenv("CONNECTOR_MODE")!="mock" or os.getenv("APP_MODE","synthetic")!="synthetic":
        return func.HttpResponse('{"status":"disabled","mode":"not_live"}',mimetype="application/json",status_code=503)
    from backend.db import build_engine
    from backend.microsoft.pipeline import status
    engine=build_engine()
    try:
        result=status(engine,stale_after_minutes=int(os.getenv("CONNECTOR_STALE_AFTER_MINUTES","120")))
        return func.HttpResponse(json.dumps(result,default=str),mimetype="application/json",status_code=503 if result["alert"] else 200)
    finally:
        engine.dispose()

@app.timer_trigger(schedule="%INGEST_SCHEDULE%",arg_name="timer",run_on_startup=False,use_monitor=True)
def poll(timer:func.TimerRequest)->None:
    try:
        result=run_poll()
        if result["status"]=="success":
            logging.info("waste_connector_poll_success")
        elif result["status"]=="disabled":
            logging.info("waste_connector_poll_disabled")
        if result["status"]=="failed":
            raise RuntimeError("connector_failed")
    except Exception:
        logging.error("waste_connector_poll_failed")
        raise RuntimeError("connector_poll_failed") from None
