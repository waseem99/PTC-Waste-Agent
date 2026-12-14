import os
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from starlette.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from backend.db import build_engine
from backend.dashboard import router as dashboard_router
from backend.ingestion.runtime import active_count

def create_app(db_url: str | None = None, static_dir: str | None = None, *, verifier=None, auth_config=None) -> FastAPI:
    if os.getenv("APP_MODE", "synthetic") != "synthetic":
        raise RuntimeError("Only synthetic mode is implemented; live mode is disabled")
    if verifier is None:
        from backend.microsoft.config import settings
        verifier,auth_config=settings()
    engine = build_engine(db_url)
    app = FastAPI(title="Waste analytics foundation", version="0.1.0")

    @app.middleware("http")
    async def security_headers(request, call_next):
        # API bodies are bounded before JSON parsing; file ingestion uses a separate adapter.
        if request.url.path.startswith("/api/") and request.method in {"POST","PUT","PATCH"}:
            length=request.headers.get("content-length")
            if length is not None and (not length.isdecimal() or int(length)>65536):
                response=JSONResponse({"detail":{"code":"request_too_large"}},status_code=413)
            else:
                body=bytearray()
                async for chunk in request.stream():
                    body.extend(chunk)
                    if len(body)>65536:
                        break
                if len(body)>65536:
                    response=JSONResponse({"detail":{"code":"request_too_large"}},status_code=413)
                else:
                    # Starlette's cached request body is replayed by BaseHTTPMiddleware.
                    request._body=bytes(body)
                    response=await call_next(request)
        else:
            response=await call_next(request)
        response.headers["X-Content-Type-Options"]="nosniff"
        response.headers["Referrer-Policy"]="no-referrer"
        response.headers["X-Frame-Options"]="DENY"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"]="no-store"
        return response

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
        return {"status": "ok", "mode": "synthetic"}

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
        app.include_router(verified_router(engine,verifier))
        if auth_config is None:
            return app
    else:
        app.include_router(dashboard_router(engine))

    folder = Path(static_dir or os.getenv("STATIC_DIR") or "frontend/dist")
    if folder.is_dir():
        app.mount("/", StaticFiles(directory=folder, html=True), name="ui")
    return app

app = create_app()
