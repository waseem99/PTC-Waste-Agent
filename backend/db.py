import os
from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url

def database_url() -> str:
    return os.getenv("DATABASE_URL", "sqlite:///./demo.db")

def build_engine(url: str | None = None):
    if os.getenv("APP_MODE")=="private-dev":
        if url is not None:
            raise RuntimeError("Private development database override blocked")
        from backend.microsoft.activation import engine as private_engine
        return private_engine()
    if os.getenv("APP_MODE","synthetic")!="synthetic":
        raise RuntimeError("Production runtime disabled")
    parsed=make_url(url or database_url())
    if parsed.get_backend_name()=="mssql":
        if os.getenv("APP_MODE","synthetic")!="synthetic" or os.getenv("SQL_COMPAT_TEST")!="1" or parsed.host not in {"127.0.0.1","localhost"} or parsed.database!="waste_compat":
            raise RuntimeError("SQL Server requires disposable local compatibility-test database")
        return create_engine(parsed,pool_pre_ping=True,isolation_level="SERIALIZABLE")
    engine = create_engine(parsed, pool_pre_ping=True)
    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def enable_fk(connection, _record):
            connection.execute("PRAGMA foreign_keys=ON")
    return engine
