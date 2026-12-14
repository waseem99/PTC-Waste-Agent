import os
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from backend.db import build_engine
from backend.dashboard import router as dashboard_router
from backend.ingestion.runtime import active_count

def create_app(db_url: str | None = None, static_dir: str | None = None, *, verifier=None) -> FastAPI:
    if os.getenv("APP_MODE", "synthetic") != "synthetic":
        raise RuntimeError("Only synthetic mode is implemented; live mode is disabled")
    engine = build_engine(db_url)
    if os.getenv("SECURED_API_REQUIRED") == "1" and verifier is None:
        raise RuntimeError("Verified identity configuration required")
    app = FastAPI(title="Waste analytics foundation", version="0.1.0")

    @app.get("/api/v1/health")
    def health():
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT COUNT(*) FROM equipment")).scalar_one()
        except SQLAlchemyError:
            raise HTTPException(status_code=503, detail="Database not ready") from None
        return {"status": "ok", "mode": "synthetic"}

    if verifier is not None:
        from backend.integrations.secure_api import router as secure_router
        app.include_router(secure_router(engine, verifier))
        return app

    @app.get("/api/v1/demo-summary")
    def demo_summary():
        try:
            with engine.connect() as conn:
                counts = {"equipment": conn.execute(text("SELECT COUNT(*) FROM equipment")).scalar_one(),
                          "quality_observations": active_count(conn, "quality"),
                          "waste_reports": active_count(conn, "waste"),
                          "machine_intervals": active_count(conn, "states")}
        except SQLAlchemyError:
            raise HTTPException(status_code=503, detail="Database not ready") from None
        return {"mode": "synthetic", "counts": counts}

    app.include_router(dashboard_router(engine))

    folder = Path(static_dir or os.getenv("STATIC_DIR") or "frontend/dist")
    if folder.is_dir():
        app.mount("/", StaticFiles(directory=folder, html=True), name="ui")
    return app

app = create_app()
