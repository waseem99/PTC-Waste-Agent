import os
from sqlalchemy import create_engine, event

def database_url() -> str:
    return os.getenv("DATABASE_URL", "sqlite:///./demo.db")

def build_engine(url: str | None = None):
    engine = create_engine(url or database_url(), pool_pre_ping=True)
    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def enable_fk(connection, _record):
            connection.execute("PRAGMA foreign_keys=ON")
    return engine
