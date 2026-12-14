from contextlib import contextmanager
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import json
import os
from uuid import uuid4
from sqlalchemy import MetaData, Table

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
    return {name: Table(name, md, autoload_with=conn) for name in names}

def guard(engine):
    if os.getenv("APP_MODE", "synthetic") != "synthetic" or engine.dialect.name != "sqlite":
        raise RuntimeError("Intelligence service is synthetic SQLite only")

@contextmanager
def write_tx(engine):
    guard(engine)
    with engine.connect() as conn:
        conn.exec_driver_sql("BEGIN IMMEDIATE")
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
