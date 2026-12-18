from alembic import context
from backend.db import build_engine, database_url

def run():
    if context.is_offline_mode():
        context.configure(url=database_url(), literal_binds=True, dialect_opts={"paramstyle": "named"})
        with context.begin_transaction():
            context.run_migrations()
    else:
        import os
        if os.getenv("APP_MODE")=="private-dev":
            raise RuntimeError("Use separately approved DBA migration process")
        engine = build_engine()
        with engine.connect() as conn:
            context.configure(connection=conn)
            with context.begin_transaction():
                context.run_migrations()
        engine.dispose()

run()
