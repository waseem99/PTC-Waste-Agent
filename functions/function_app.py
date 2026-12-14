import azure.functions as func
import logging
import os
import json

app=func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)

def run_poll():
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
        result=sync(engine,FixtureReader(os.environ["CONNECTOR_FIXTURE_DIR"]))
        return {"status":result["status"],"mode":"synthetic"}
    finally:
        engine.dispose()

@app.route(route="foundation-health",methods=["GET"])
def foundation_health(req:func.HttpRequest)->func.HttpResponse:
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
