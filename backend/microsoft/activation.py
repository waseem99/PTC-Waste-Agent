"""Explicit private-development activation; never a production or approval authority."""
import json
import os
import re
from pathlib import Path
from hashlib import sha256
from sqlalchemy import create_engine,text
from sqlalchemy.exc import SQLAlchemyError
from backend.microsoft.preflight import validate

ROLES={"api","ingest"}

def load(role=None):
    # All values supplied by authorized IT outside the repository; reference equality
    # is a configuration consistency check, not proof of human authorization.
    try:
        if os.getenv("APP_MODE")!="private-dev" or os.getenv("GITHUB_ACTIONS")=="true" or os.getenv("SQL_COMPAT_TEST")=="1" or os.getenv("DEMO_WRITE_ENABLED")=="1" or os.getenv("DEMO_HISTORY_ENABLED")=="1" or "DATABASE_URL" in os.environ:
            raise ValueError()
        selected=os.environ["PRIVATE_DEV_ROLE"]
        if selected not in ROLES or (role is not None and selected!=role):
            raise ValueError()
        path=Path(os.environ["PRIVATE_DEV_CONFIG"])
        if not path.is_absolute():
            raise ValueError()
        path=path.resolve()
        if path.is_relative_to(Path.cwd().resolve()):
            raise ValueError()
        raw=path.read_bytes()
        if len(raw)>65536 or sha256(raw).hexdigest()!=os.environ["PRIVATE_DEV_CONFIG_SHA256"]:
            raise ValueError()
        data=json.loads(raw)
        url,ids,host=validate(data)
        if data["approval_ref"]!=os.environ["PRIVATE_DEV_APPROVAL_REF"] or not re.fullmatch(r"waste_dev_[a-zA-Z0-9_]{1,80}",url.database or ""):
            raise ValueError()
        if selected=="api" and os.getenv("AUTH_MODE")!="verified":
            raise ValueError()
        return data,url,ids,host,selected
    except (KeyError,ValueError,TypeError,AttributeError,OSError):
        raise RuntimeError("Private development activation blocked") from None

def engine(role=None,factory=create_engine):
    _,url,_,_,selected=load(role)
    result=None
    try:
        result=factory(url,pool_pre_ping=True,isolation_level="SERIALIZABLE",connect_args={"timeout":10},hide_parameters=True)
        with result.connect() as conn:
            info=conn.execute(text("SELECT CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) AS collation, CAST(SERVERPROPERTY('EngineEdition') AS int) AS edition")).mappings().one()
            versions=conn.execute(text("SELECT version_num FROM dbo.alembic_version")).scalars().all()
            if info["edition"]!=5 or info["collation"]!="Latin1_General_100_BIN2_UTF8" or versions!=["0008"]:
                raise RuntimeError("Private development database requires reviewed schema")
        result._waste_private_role=selected
        return result
    except (SQLAlchemyError,ImportError,RuntimeError):
        if result is not None:
            result.dispose()
        raise RuntimeError("Private development database unavailable or not reviewed") from None

def check_engine(engine,purpose=None):
    _,url,_,_,role=load()
    if engine.dialect.name!="mssql" or engine.url!=url or getattr(engine,"_waste_private_role",None)!=role:
        raise RuntimeError("Unapproved private development engine")
    if purpose is not None and (role!="ingest" or purpose!="ingestion"):
        raise RuntimeError("Private development domain writes disabled")

def identity_matches(verifier,auth_config):
    _,_,ids,_,_=load("api")
    if verifier is None or not auth_config or verifier.tenant!=ids["tenant"] or verifier.audience!=ids["api"] or verifier.clients!=frozenset({ids["spa"],ids["connector"]}) or auth_config.get("client_id")!=ids["spa"]:
        raise RuntimeError("Private development identity configuration mismatch")
