import os
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from backend.security import SecurityMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from backend.db import build_engine
from backend.dashboard import router as dashboard_router
from backend.ingestion.runtime import active_count

def create_app(db_url: str | None = None, static_dir: str | None = None, *, verifier=None, auth_config=None, partial_scope=None) -> FastAPI:
    private_dev=os.getenv("APP_MODE")=="private-dev"
    if not private_dev and os.getenv("APP_MODE","synthetic")!="synthetic":
        raise RuntimeError("Production mode is disabled")
    if private_dev:
        from backend.microsoft.activation import load
        load("api")
        if verifier is not None or db_url is not None:
            raise RuntimeError("Private development overrides blocked")
    if verifier is None:
        from backend.microsoft.config import settings
        verifier,auth_config=settings()
    if private_dev:
        from backend.microsoft.activation import identity_matches
        identity_matches(verifier,auth_config)
    scope_path=os.getenv("PARTIAL_SCOPE_REVIEW_CONFIG")
    if scope_path:
        from backend.ingestion.partial_scope import load_profile
        if partial_scope is not None:
            raise RuntimeError("Conflicting scope profiles")
        partial_scope=load_profile(scope_path,os.environ["PARTIAL_SCOPE_REVIEW_SHA256"])
    if partial_scope is not None and (private_dev or verifier is None):
        raise RuntimeError("Partial scope is an authenticated offline review only")
    engine = build_engine(db_url)
    if partial_scope is not None and engine.dialect.name!="sqlite":
        engine.dispose()
        raise RuntimeError("Partial scope requires isolated SQLite review")
    app = FastAPI(title="Waste analytics foundation", version="0.1.0")

    app.add_middleware(SecurityMiddleware)

    @app.get("/api/v1/auth/config")
    def authentication_config():
        return auth_config if verifier is not None and auth_config else {"mode":"verified"} if verifier is not None else {"mode":"demo"}

    @app.get("/api/v1/health")
    def health():
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT COUNT(*) FROM equipment")).scalar_one()
        except SQLAlchemyError:
            raise HTTPException(status_code=503, detail="Database not ready") from None
        return {"status": "ok", "mode": "partial-scope-review" if partial_scope is not None else "private-dev" if private_dev else "synthetic"}

    @app.get("/api/v1/demo-summary",include_in_schema=verifier is None)
    def demo_summary():
        if verifier is not None:
            raise HTTPException(404,detail="Not available")
        try:
            with engine.connect() as conn:
                counts = {"equipment": conn.execute(text("SELECT COUNT(*) FROM equipment")).scalar_one(),
                          "quality_observations": active_count(conn, "quality"),
                          "waste_reports": active_count(conn, "waste"),
                          "machine_intervals": active_count(conn, "states")}
        except SQLAlchemyError:
            raise HTTPException(status_code=503, detail="Database not ready") from None
        return {"mode": "synthetic", "counts": counts}

    if verifier is not None:
        from backend.microsoft.sandbox import router as verified_router
        # Integration sandbox explicitly excludes all unauthenticated demo routes.
        app.include_router(verified_router(engine,verifier,private_dev=private_dev,partial_scope=partial_scope))
        if auth_config is None:
            return app
    else:
        app.include_router(dashboard_router(engine))
        from backend.equipment_views import router as equipment_views
        app.include_router(equipment_views(engine), prefix="/api/v1")

    folder = Path(static_dir or os.getenv("STATIC_DIR") or "frontend/dist")
    if folder.is_dir():
        app.mount("/", StaticFiles(directory=folder, html=True), name="ui")
    return app

app = create_app()
