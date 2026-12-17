"""Private-dev read-only SQL checks and offline connector configuration preparation.

Never executes migrations, configures permissions, or starts the application.
"""
import json
import re
from pathlib import Path
from urllib.parse import urlsplit
from sqlalchemy import create_engine,text
from sqlalchemy.exc import SQLAlchemyError
from backend.microsoft.sql import azure_sql_url
from backend.microsoft.identity import uuid

def https_host(value):
    if not isinstance(value,str) or len(value)>253 or not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?",value) or "." not in value or any(not p or p.startswith("-") or p.endswith("-") for p in value.split(".")):
        raise ValueError("invalid_api_host")
    if urlsplit("https://"+value).hostname!=value:
        raise ValueError("invalid_api_host")
    return value

def validate(data):
    if not isinstance(data,dict) or set(data)!={"environment","approval_ref","sql","entra","api_host","monitor"} or data["environment"]!="private-dev":
        raise ValueError("private_dev_required")
    if not isinstance(data["approval_ref"],str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",data["approval_ref"]):
        raise ValueError("approval_reference_required")
    sql=data["sql"]
    if set(sql)!={"server","database","managed_identity_client_id"}:
        raise ValueError("invalid_sql_configuration")
    url=azure_sql_url(sql["server"],sql["database"],sql["managed_identity_client_id"])
    entra=data["entra"]
    if set(entra)!={"tenant","api","spa","connector"}:
        raise ValueError("invalid_entra_configuration")
    ids={k:uuid(v) for k,v in entra.items()}
    if len(set(ids.values()))!=4:
        raise ValueError("distinct_registrations_required")
    host=https_host(data["api_host"])
    monitor=data["monitor"]
    if set(monitor)!={"stale_after_minutes"} or type(monitor["stale_after_minutes"]) is not int or not 5<=monitor["stale_after_minutes"]<=1440:
        raise ValueError("invalid_monitor_configuration")
    return url,ids,host

def sql_probe(data,engine_factory=create_engine):
    """Read-only metadata; explicit operator invocation only, no real connection in CI."""
    url,_,_=validate(data)
    engine=None
    try:
        engine=engine_factory(url,pool_pre_ping=True,connect_args={"timeout":10},isolation_level="SERIALIZABLE")
        with engine.connect() as conn:
            row=conn.execute(text("SELECT CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) AS collation, CAST(SERVERPROPERTY('EngineEdition') AS int) AS edition, CASE WHEN OBJECT_ID('dbo.alembic_version','U') IS NULL THEN 0 ELSE 1 END AS has_version")).mappings().one()
            version=None
            if row["has_version"]:
                versions=conn.execute(text("SELECT version_num FROM dbo.alembic_version")).scalars().all()
                if len(versions)!=1:
                    return {"status":"blocked","reason":"unexpected_migration_heads","live_runtime_enabled":False}
                version=versions[0]
            # No DDL or writes. Runtime is deliberately not enabled by success.
            ready=row["edition"]==5 and row["collation"]=="Latin1_General_100_BIN2_UTF8" and version=="0008"
            return {"status":"ready_for_review" if ready else "blocked","schema_current":version=="0008","azure_sql_database":row["edition"]==5,
                "tested_collation":row["collation"]=="Latin1_General_100_BIN2_UTF8","live_runtime_enabled":False}
    except (SQLAlchemyError,ImportError):
        return {"status":"blocked","reason":"sql_connection_or_probe_failed","live_runtime_enabled":False}
    finally:
        if engine is not None:
            engine.dispose()

def connector(data,template,*,read_only=False):
    _,ids,host=validate(data)
    # Operate on trusted repository template; preserve only canonical tool allowlist.
    document=json.loads(Path(template).read_text())
    if document.get("basePath")!="/api/v1/verified" or set(document.get("paths",{}))!={"/kpis","/copilot/cases","/copilot/cases/{case_id}/guidance","/copilot/native-evidence"}:
        raise ValueError("invalid_connector_template")
    if read_only:
        document["paths"].pop("/copilot/cases/{case_id}/guidance")
        if any(set(ops)!={"get"} for ops in document["paths"].values()):
            raise ValueError("invalid_read_only_connector")
    doc=json.dumps(document).replace("api.example.invalid",host).replace("REPLACE-TENANT",ids["tenant"]).replace("REPLACE-API",ids["api"])
    return json.loads(doc)

def main():
    import argparse
    import os
    parser=argparse.ArgumentParser()
    parser.add_argument("operation",choices=["validate","sql-probe","connector"])
    parser.add_argument("--config",required=True)
    parser.add_argument("--output")
    parser.add_argument("--authorized-private-dev",action="store_true")
    parser.add_argument("--synthetic-tools",action="store_true",help="Only for local synthetic regression")
    args=parser.parse_args()
    try:
        data=json.loads(Path(args.config).read_text())
        validate(data)
        if args.operation=="sql-probe":
            if not args.authorized_private_dev or os.getenv("GITHUB_ACTIONS")=="true":
                raise ValueError("explicit_private_dev_authorization_required")
            report=sql_probe(data)
        elif args.operation=="connector":
            if not args.output:
                raise ValueError("private_output_required")
            out=Path(args.output)
            # Never write into working tree. Output file should stay in approved private location.
            if out.resolve().is_relative_to(Path.cwd().resolve()):
                raise ValueError("private_output_required")
            with out.open("x",encoding="utf-8") as dest:
                json.dump(connector(data,"copilot/connector.swagger.json",read_only=not args.synthetic_tools),dest,indent=2)
            report={"status":"prepared","live_runtime_enabled":False}
        else:
            report={"status":"valid_configuration","live_runtime_enabled":False}
    except (ValueError,KeyError,TypeError,AttributeError,OSError):
        report={"status":"blocked","reason":"configuration_or_authorization_invalid","live_runtime_enabled":False}
    print(json.dumps(report))
    if report["status"]=="blocked":
        raise SystemExit(1)

if __name__=="__main__":
    main()
