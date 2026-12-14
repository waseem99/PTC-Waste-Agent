import azure.functions as func
import logging

app = func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)

@app.route(route="foundation-health", methods=["GET"])
def foundation_health(req: func.HttpRequest) -> func.HttpResponse:
    return func.HttpResponse('{"status":"ok","mode":"synthetic","ingestion":"not implemented"}', mimetype="application/json")

@app.timer_trigger(schedule="%INGEST_SCHEDULE%", arg_name="timer", run_on_startup=False, use_monitor=True)
def ingestion_placeholder(timer: func.TimerRequest) -> None:
    logging.info("Synthetic foundation timer only; no external ingestion")
