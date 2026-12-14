"""Resumable synthetic delta polling; checkpoint only after complete successful cycle."""
import hashlib
import logging
from sqlalchemy import select
from backend.intelligence.common import reflected,write_tx,guard,timestamp,uid
from backend.ingestion.runtime import ingest
from backend.integrations.graph import GraphError

LOG=logging.getLogger(__name__)
def hashed(value):
    return hashlib.sha256(value.encode()).hexdigest()

def scope_for(drive):
    return hashed(drive.kind+":"+drive.drive_id+":"+drive.folder_id)

def poll(engine,graph,drive):
    guard(engine)
    scope=scope_for(drive)
    run=uid()
    counts=dict(accepted=0,duplicates=0,rejected=0)
    with write_tx(engine) as conn:
        t=reflected(conn,"connector_checkpoints","connector_runs")
        c,r=t["connector_checkpoints"],t["connector_runs"]
        cp=conn.execute(select(c).where(c.c.scope==scope)).mappings().first()
        if cp is None:
            conn.execute(c.insert().values(scope=scope,generation=0,status="new"))
            cursor,generation=None,0
        else:
            cursor,generation=cp["cursor"],cp["generation"]
            if cp["status"]=="running":
                raise GraphError("poll_already_running")
        conn.execute(c.update().where(c.c.scope==scope).values(status="running",last_attempt=timestamp(),reason=None))
        conn.execute(r.insert().values(id=run,scope=scope,started_at=timestamp(),status="running",**counts))
    status,reason="success",None
    try:
        items,next_cursor=graph.changes(drive,cursor)
        for item_id,item in items.items():
            item_hash=hashed(item_id)
            with engine.connect() as conn:
                t=reflected(conn,"connector_items")
                i=t["connector_items"]
                known=conn.execute(select(i).where(i.c.scope==scope,i.c.item_hash==item_hash)).mappings().first()
            if "deleted" in item or item.get("parentReference",{}).get("id")!=drive.folder_id:
                if known:
                    raise GraphError("known_item_removed_requires_review")
                continue
            if "file" not in item:
                continue
            key,revision,fmt,payload=graph.download(drive,item)
            with engine.connect() as conn:
                t=reflected(conn,"source_heads","source_versions")
                h,v=t["source_heads"],t["source_versions"]
                previous=conn.execute(select(v.c.revision).join(h,h.c.source_id==v.c.id).where(h.c.source_kind==drive.kind,h.c.external_key==key)).scalar()
            result=ingest(engine,kind=drive.kind,external_key=key,revision=revision,payload=payload,fmt=fmt,expected_previous=previous)
            if result.status=="rejected":
                counts["rejected"]+=1
                raise GraphError("ingestion_rejected")
            with engine.connect() as conn:
                t=reflected(conn,"source_heads","source_versions")
                h,v=t["source_heads"],t["source_versions"]
                current=conn.execute(select(v.c.revision).join(h,h.c.source_id==v.c.id).where(h.c.source_kind==drive.kind,h.c.external_key==key)).scalar()
            if current!=revision:
                raise GraphError("previous_revision_reappeared_requires_review")
            counts["accepted" if result.status=="accepted" else "duplicates"]+=1
            with write_tx(engine) as conn:
                t=reflected(conn,"connector_items")
                i=t["connector_items"]
                values=dict(revision=revision,source_key=key)
                if conn.execute(i.update().where(i.c.scope==scope,i.c.item_hash==item_hash).values(**values)).rowcount==0:
                    conn.execute(i.insert().values(scope=scope,item_hash=item_hash,**values))
    except GraphError as exc:
        status,reason="blocked",str(exc)
    except Exception:
        status,reason="failed","unexpected_failure"
    with write_tx(engine) as conn:
        t=reflected(conn,"connector_checkpoints","connector_runs")
        c,r=t["connector_checkpoints"],t["connector_runs"]
        changes=dict(status=status,reason=reason,last_attempt=timestamp())
        if status=="success":
            changes.update(cursor=next_cursor,generation=generation+1,last_success=timestamp())
        if conn.execute(c.update().where(c.c.scope==scope,c.c.generation==generation,c.c.status=="running").values(**changes)).rowcount!=1:
            raise GraphError("checkpoint_conflict")
        conn.execute(r.update().where(r.c.id==run).values(status=status,reason=reason,finished_at=timestamp(),**counts))
    LOG.info("connector scope=%s status=%s accepted=%d duplicate=%d rejected=%d",scope[:12],status,counts["accepted"],counts["duplicates"],counts["rejected"])
    return dict(run_id=run,status=status,reason=reason,**counts)

def recover_interrupted(engine,drive,*,confirmed_stopped=False):
    # Manual recovery only after confirming no worker is still running.
    if not confirmed_stopped:
        raise GraphError("worker_stop_confirmation_required")
    with write_tx(engine) as conn:
        t=reflected(conn,"connector_checkpoints","connector_runs")
        c,r=t["connector_checkpoints"],t["connector_runs"]
        scope=scope_for(drive)
        conn.execute(c.update().where(c.c.scope==scope,c.c.status=="running").values(status="failed",reason="interrupted"))
        conn.execute(r.update().where(r.c.scope==scope,r.c.status=="running").values(status="failed",reason="interrupted",finished_at=timestamp()))

def health(engine):
    guard(engine)
    with engine.connect() as conn:
        c=reflected(conn,"connector_checkpoints")["connector_checkpoints"]
        return [{"scope":row["scope"],"status":row["status"],"reason":row["reason"],"last_success":row["last_success"],"last_attempt":row["last_attempt"],"generation":row["generation"]} for row in conn.execute(select(c)).mappings()]
