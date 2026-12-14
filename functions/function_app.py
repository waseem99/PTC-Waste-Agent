import azure.functions as func
import json
import logging
import os

app=func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)

@app.route(route="foundation-health",methods=["GET"])
def foundation_health(req:func.HttpRequest)->func.HttpResponse:
    if os.getenv("MOCK_POLL_ENABLED")!="1":
        return func.HttpResponse(json.dumps({"status":"disabled","mode":"mock-only"}),mimetype="application/json",status_code=503)
    from backend.db import build_engine
    from backend.integrations.poll import health
    engine=build_engine()
    try:
        rows=health(engine)
        ok=bool(rows) and all(x["status"]=="success" for x in rows)
        return func.HttpResponse(json.dumps({"status":"ok" if ok else "attention","mode":"mock-only","checkpoints":rows},default=str),mimetype="application/json",status_code=200 if ok else 503)
    finally:
        engine.dispose()

@app.timer_trigger(schedule="%INGEST_SCHEDULE%",arg_name="timer",run_on_startup=False,use_monitor=True)
def ingestion_poll(timer:func.TimerRequest)->None:
    if os.getenv("MOCK_POLL_ENABLED")!="1" or os.getenv("APP_MODE","synthetic")!="synthetic":
        logging.info("Ingestion disabled; no external connections")
        return
    from backend.db import build_engine
    from backend.integrations.mock import mock_backfill
    engine=build_engine()
    try:
        result=mock_backfill(engine)
        if any(x["status"]!="success" for x in result):
            raise RuntimeError("Mock ingestion requires attention")
    finally:
        engine.dispose()
