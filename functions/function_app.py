import azure.functions as func
import logging
import os
import json

app=func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)

def run_poll():
    # Real tenant access and SQL ingestion are intentionally gated until review.
    if os.getenv("CONNECTOR_MODE")!="mock":
        return {"status":"disabled","mode":"not_live"}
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
    if os.getenv("CONNECTOR_MODE")!="mock":
        return func.HttpResponse('{"status":"disabled","mode":"not_live"}',mimetype="application/json",status_code=503)
    from backend.db import build_engine
    from backend.microsoft.pipeline import status
    engine=build_engine()
    try:
        result=status(engine)
        return func.HttpResponse(json.dumps(result,default=str),mimetype="application/json",status_code=503 if result["alert"] else 200)
    finally:
        engine.dispose()

@app.timer_trigger(schedule="%INGEST_SCHEDULE%",arg_name="timer",run_on_startup=False,use_monitor=True)
def poll(timer:func.TimerRequest)->None:
    try:
        result=run_poll()
        logging.info("connector_status=%s mode=%s",result["status"],result["mode"])
        if result["status"]=="failed":
            raise RuntimeError("connector_failed")
    except Exception:
        logging.error("connector_poll_failed")
        raise RuntimeError("connector_poll_failed") from None
