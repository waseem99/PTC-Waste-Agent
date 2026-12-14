from contextlib import contextmanager
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import json
import os
from uuid import uuid4
from sqlalchemy import MetaData, Table
from sqlalchemy.dialects.mssql import DATETIMEOFFSET

DEFINITION = "synthetic-waste-v1"

class RuleError(ValueError):
    pass

def uid():
    return uuid4().hex

def utc(value):
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
        raise RuleError("explicit_timezone_required")
    return value.astimezone(timezone.utc).replace(tzinfo=None)

def timestamp():
    return datetime.now(timezone.utc).replace(tzinfo=None)

def encoded(value):
    return json.dumps(value, default=str, sort_keys=True, separators=(",", ":"))

def digest(value):
    return hashlib.sha256(encoded(value).encode()).hexdigest()

def reflected(conn, *names):
    md = MetaData()
    tables={name:Table(name,md,autoload_with=conn) for name in names}
    if conn.dialect.name=="mssql":
        from backend.microsoft.sql import UTCOffset
        for table in md.tables.values():
            for col in table.columns:
                if isinstance(col.type,DATETIMEOFFSET):
                    col.type=UTCOffset()
    return tables

def guard(engine):
    if os.getenv("APP_MODE")=="private-dev":
        from backend.microsoft.activation import check_engine
        check_engine(engine)
        return
    if os.getenv("APP_MODE","synthetic")!="synthetic":
        raise RuntimeError("Intelligence service is synthetic only")
    if engine.dialect.name=="sqlite":
        return
    if engine.dialect.name=="mssql" and os.getenv("SQL_COMPAT_TEST")=="1" and engine.url.host in {"localhost","127.0.0.1"} and engine.url.database=="waste_compat":
        return
    raise RuntimeError("Only SQLite or disposable SQL Server compatibility test permitted")

def begin_read(conn):
    if conn.dialect.name=="sqlite":
        conn.exec_driver_sql("BEGIN")

def begin_write(conn):
    if conn.dialect.name=="sqlite":
        conn.exec_driver_sql("BEGIN IMMEDIATE")
    else:
        # Start the implicit transaction before requesting the application lock.
        conn.exec_driver_sql("SELECT TOP (1) id FROM equipment").all()
        result=conn.exec_driver_sql("SET NOCOUNT ON; DECLARE @r int; EXEC @r=sp_getapplock @Resource='synthetic-waste-writer', @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000; SELECT @r").scalar_one()
        conn.exec_driver_sql("SET NOCOUNT OFF")
        if result<0:
            raise RuleError("database_lock_failed")

def guard_write(engine,purpose="domain"):
    guard(engine)
    if os.getenv("APP_MODE")=="private-dev":
        from backend.microsoft.activation import check_engine
        check_engine(engine,purpose)

@contextmanager
def write_tx(engine,*,purpose="domain"):
    guard_write(engine,purpose)
    with engine.connect() as conn:
        begin_write(conn)
        try:
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise

def pct(numerator, denominator):
    if denominator is None or denominator <= 0 or numerator is None:
        return None
    return Decimal(100) * Decimal(numerator) / Decimal(denominator)

def rounded(value):
    return None if value is None else value.quantize(Decimal("0.000001"))

def window(start, end):
    a, b = utc(start), utc(end)
    if b <= a:
        raise RuleError("invalid_window")
    return a, b

def identifier(value, limit=128):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise RuleError("invalid_identifier")
    return value.strip()
