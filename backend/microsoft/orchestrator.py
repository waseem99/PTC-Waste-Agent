"""Explicit manifest-based multi-source polling, independently recoverable sources."""
from hashlib import sha256
from backend.microsoft.config import strict_json
import logging
from pathlib import Path
import os
import httpx
from backend.microsoft.graph import GraphError,managed_identity_token
from backend.microsoft.source_config import reader_from_manifest
from backend.microsoft.pipeline import sync,configuration,status
from backend.intelligence.common import guard

def readers(client,token,manifests,**options):
    if not isinstance(manifests,list) or not 1<=len(manifests)<=20:
        raise GraphError("invalid_source_batch")
    result=[]
    aliases=set()
    source_items=set()
    list_ids=set()
    for manifest in manifests:
        reader=reader_from_manifest(client,token,manifest,**options)
        if reader.source.alias in aliases:
            raise GraphError("duplicate_source_alias")
        aliases.add(reader.source.alias)
        for key in reader.source.items:
            item=(reader.source.drive_id,key)
            if item in source_items:
                raise GraphError("duplicate_source_item")
            source_items.add(item)
        if manifest["transport"]=="list":
            for item in manifest["expected_ids"]:
                key=(reader.source.drive_id,item)
                if key in list_ids:
                    raise GraphError("duplicate_list_item")
                list_ids.add(key)
        result.append(reader)
    return result

def poll_sources(engine,client,token,manifests,*,stale_after_minutes=120,**options):
    guard(engine)
    selected=readers(client,token,manifests,**options)
    outcomes=[]
    for reader in selected:
        try:
            run=sync(engine,reader)
            outcomes.append(run["status"])
        except Exception:
            # No exception text, tenant identifiers, URL or cursor in logs/summary.
            outcomes.append("failed")
    health=status(engine,stale_after_minutes=stale_after_minutes,expected_keys=[configuration(r) for r in selected])
    failed=outcomes.count("failed")
    return {"status":"failed" if failed or health["alert"] else "success","sources":len(selected),"failed":failed,
            "missing_expected_connectors":health["missing_expected_connectors"],"alert":health["alert"]}

def private_manifests():
    try:
        path=Path(os.environ["PRIVATE_DEV_SOURCE_MANIFEST"])
        if not path.is_absolute():
            raise ValueError()
        path=path.resolve()
        if path.is_relative_to(Path.cwd().resolve()):
            raise ValueError()
        raw=path.read_bytes()
        if len(raw)>500000 or sha256(raw).hexdigest()!=os.environ["PRIVATE_DEV_SOURCE_SHA256"]:
            raise ValueError()
        return strict_json(raw)
    except (KeyError,ValueError,OSError):
        raise RuntimeError("Private source manifest blocked") from None

def silence_transport_logs():
    for name in ("httpx","httpcore","azure","azure.core.pipeline.policies.http_logging_policy"):
        logging.getLogger(name).setLevel(logging.CRITICAL)

def private_poll():
    from backend.microsoft.activation import load,engine
    data,_,_,_,_=load("ingest")
    if os.getenv("CONNECTOR_MODE")!="private-dev" or os.getenv("PRIVATE_DEV_BACKFILL_ENABLED")=="1":
        raise RuntimeError("Private development polling disabled")
    manifests=private_manifests()
    # Graph URLs may carry opaque cursor/preauthenticated download values.
    silence_transport_logs()
    # Validate all scope before obtaining any token or opening database.
    with httpx.Client(timeout=httpx.Timeout(20,connect=5),trust_env=False,follow_redirects=False) as client:
        readers(client,lambda:"not_requested",manifests)
        token=managed_identity_token(data["sql"]["managed_identity_client_id"])
        db=engine("ingest")
        try:
            result=poll_sources(db,client,token,manifests,stale_after_minutes=data["monitor"]["stale_after_minutes"])
            return dict(result,mode="private-dev")
        finally:
            db.dispose()

def private_health():
    from backend.microsoft.activation import load,engine
    data,_,_,_,_=load("ingest")
    with httpx.Client(timeout=5,trust_env=False) as client:
        selected=readers(client,lambda:"not_requested",private_manifests())
        db=engine("ingest")
        try:
            result=status(db,stale_after_minutes=data["monitor"]["stale_after_minutes"],expected_keys=[configuration(r) for r in selected])
            # Do not expose per-source state identifiers or internal records from function endpoint.
            return {"mode":"private-dev","alert":result["alert"],"missing_expected_connectors":result["missing_expected_connectors"]}
        finally:
            db.dispose()
