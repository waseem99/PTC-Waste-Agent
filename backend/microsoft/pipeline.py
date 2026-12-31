"""Resumable per-source import with fenced checkpoints and bounded scheduling."""
from datetime import timedelta,timezone
from sqlalchemy import select
from backend.intelligence.common import reflected,write_tx,guard,uid,timestamp,digest,window, begin_read
from backend.intelligence.admin import published_mapping
from backend.ingestion.runtime import attempt,head_for,tables as ingestion_tables
from backend.ingestion.adapters import parse,Invalid
from backend.microsoft.graph import GraphError,stamp

LEASE=timedelta(minutes=15)

def configuration(reader):
    source=reader.source
    if not source.items or len(source.items)>2000:
        raise GraphError("invalid_manifest")
    for item,spec in source.items.items():
        if not isinstance(item,str) or spec.get("kind") not in {"quality","states","waste"} or spec.get("fmt") not in {"json","xlsx"}:
            raise GraphError("invalid_manifest")
        if stamp(spec["end"])<=stamp(spec["start"]):
            raise GraphError("invalid_manifest")
    return digest([source.alias,source.drive_id,source.items])

def start(engine,key,*,due_since=None,worker=False):
    with write_tx(engine,purpose="ingestion") as conn:
        t=reflected(conn,"connector_state","connector_runs")
        s,r=t["connector_state"],t["connector_runs"]
        now=timestamp()
        state=conn.execute(select(s).where(s.c.id==key)).mappings().first()
        # The due check is in the same serialized transaction as lease acquisition.
        if (due_since is not None and state and state["last_status"]=="success"
                and state["last_success"] is not None and state["last_success"]>=due_since):
            # Completion may cross a UTC schedule boundary. Only the window
            # actually claimed by the previous poll is satisfied.
            if not worker or conn.execute(select(r.c.id).where(
                    r.c.connector_id==key,r.c.status=="success",r.c.started_at>=due_since
            ).limit(1)).first():
                return None,None
        if state and state["lease"] and state["lease_until"]>now:
            raise GraphError("connector_busy")
        if not state:
            conn.execute(s.insert().values(id=key,last_status="new"))
        elif state["lease"]:
            conn.execute(r.update().where(r.c.id==state["lease"],r.c.status=="running").values(status="interrupted",reason="lease_expired",finished_at=now))
        run=uid()
        conn.execute(r.insert().values(id=run,connector_id=key,started_at=now,status="running",accepted=0,duplicates=0,rejected=0))
        conn.execute(s.update().where(s.c.id==key).values(lease=run,lease_until=now+LEASE,last_status="running"))
        return run,state["checkpoint"] if state else None

def owned(conn,key,run):
    t=reflected(conn,"connector_state","connector_runs")
    s=t["connector_state"]
    state=conn.execute(select(s).where(s.c.id==key)).mappings().one()
    if state["lease"]!=run or state["lease_until"]<=timestamp():
        raise GraphError("lease_lost")
    return t

def finish(engine,key,run,status,reason,checkpoint=None):
    with write_tx(engine,purpose="ingestion") as conn:
        t=owned(conn,key,run)
        s,r=t["connector_state"],t["connector_runs"]
        now=timestamp()
        conn.execute(r.update().where(r.c.id==run).values(status=status,reason=reason,finished_at=now))
        fields=dict(lease=None,lease_until=None,last_status=status)
        if status=="success":
            if checkpoint is not None:
                fields["last_success"]=now
                fields["checkpoint"]=checkpoint
        conn.execute(s.update().where(s.c.id==key).values(**fields))
        return dict(conn.execute(select(r).where(r.c.id==run)).mappings().one())

def check_states(parsed,a,b):
    from backend.ingestion.stop_windows import summarize
    from backend.ingestion.fleet import PROFILES
    if {v["equipment_code"] for v in parsed} != set(PROFILES):
        raise GraphError("incomplete_state_fleet")
    for eq in PROFILES:
        spans=sorted((f["starts_at"],f["ends_at"],{"RUN":"RUN","STOP":"PLANNED","FAIL":"UNPLANNED"}.get(f["state"]))
                    for f in parsed if f["equipment_code"]==eq)
        if not summarize(spans,a,b)["coverage_complete"]:
            raise GraphError("invalid_state_coverage")

def apply_item(engine,key,run,reader,row,spec,revision,payload,*,state_worker=False):
    from hashlib import sha256
    kind=spec["kind"]
    external="graph:"+digest([reader.source.drive_id,row["id"]])
    with write_tx(engine,purpose="ingestion") as conn:
        t=owned(conn,key,run)
        s,r=t["connector_state"],t["connector_runs"]
        conn.execute(s.update().where(s.c.id==key).values(lease_until=timestamp()+LEASE))
        it=ingestion_tables(conn)
        current=head_for(conn,it,kind,external)
        mapping=published_mapping(conn,kind)
        # Reject out-of-manifest time ranges before mutating the fact tables.
        a,b=window(stamp(spec["start"]),stamp(spec["end"]))
        try:
            parsed=parse(kind,payload,spec["fmt"],mapping,[])
            if state_worker:
                check_states(parsed,a,b)
            for fact in parsed:
                if kind=="quality":
                    valid=a<=fact["observed_at"]<b
                else:
                    valid=a<=fact["starts_at"]<fact["ends_at"]<=b
                if not valid:
                    raise GraphError("outside_reporting_window")
        except Invalid:
            # Normal adapter owns durable rejection diagnostics.
            pass
        result=attempt(conn,kind,external,revision,current["revision"] if current else None,
            sha256(payload).hexdigest(),payload,spec["fmt"],mapping)
        head=head_for(conn,it,kind,external)
        status=result.status
        if status=="duplicate" and (head is None or head["revision"]!=revision):
            status="rejected"
        field={"accepted":"accepted","duplicate":"duplicates","rejected":"rejected"}[status]
        conn.execute(r.update().where(r.c.id==run).values(**{field:r.c[field]+1}))
        return status

def renew(engine,key,run):
    with write_tx(engine,purpose="ingestion") as conn:
        s=owned(conn,key,run)["connector_state"]
        conn.execute(s.update().where(s.c.id==key).values(lease_until=timestamp()+LEASE))

def sync(engine,reader,*,backfill=None,reset=False,due_since=None,worker_feed=None,check=None):
    """Atomic per-file import; checkpoint only after entire selected batch succeeds.

    Callers may inject mocked Graph transport; real ingestion into live SQL remains disabled.
    Backfill is a full enumeration over approved manifest windows, never a modified-time filter.
    """
    guard(engine)
    if worker_feed is not None:
        from backend.intelligence.common import guard_write
        guard_write(engine,"ingestion")
        import os
        training_states=worker_feed=="states" and engine.dialect.name=="sqlite" and os.getenv("APP_MODE")=="synthetic"
        if ((worker_feed not in {"quality","waste"} and not training_states) or due_since is None or reset or backfill
                or not callable(check) or {spec["kind"] for spec in reader.source.items.values()}!={worker_feed}):
            raise GraphError("invalid_worker_schedule")
    elif due_since is not None:
        import os
        if os.getenv("APP_MODE","synthetic")!="synthetic" or engine.dialect.name!="sqlite" or backfill or reset:
            raise GraphError("scheduled_review_requires_synthetic_sqlite")
    key=configuration(reader)
    selected=set(reader.source.items)
    if backfill:
        a,b=window(*backfill)
        if b-a>timedelta(days=366):
            raise GraphError("backfill_range_too_large")
        selected=set()
        for item,spec in reader.source.items.items():
            x,y=window(stamp(spec["start"]),stamp(spec["end"]))
            if x<b and y>a:
                if x<a or y>b:
                    raise GraphError("partial_manifest_window")
                selected.add(item)
        if not selected:
            raise GraphError("empty_backfill_manifest")
    run,checkpoint=start(engine,key,due_since=due_since,worker=worker_feed is not None)
    if run is None:
        return {"status":"not_due"}
    try:
        rows,new_checkpoint=reader.delta(None if backfill or reset else checkpoint)
        if worker_feed:
            check()
            if not new_checkpoint:
                raise GraphError("missing_checkpoint")
        found={row["id"] for row in rows if row["id"] in selected}
        if (backfill or reset or checkpoint is None) and found!=selected:
            raise GraphError("manifest_items_missing")
        for row in rows:
            if row["id"] not in selected:
                continue
            if "deleted" in row:
                raise GraphError("source_deleted_review_required")
            if worker_feed:
                check()
                renew(engine,key,run)
            revision,payload=reader.download(row)
            if worker_feed:
                check()
            status=apply_item(engine,key,run,reader,row,reader.source.items[row["id"]],revision,payload,state_worker=worker_feed=="states")
            if status=="rejected":
                raise GraphError("adapter_rejected")
        if worker_feed:
            check()
        return finish(engine,key,run,"success",None,None if backfill else new_checkpoint)
    except GraphError as exc:
        # Only allow stable internally generated codes, never URLs, response bodies or tokens.
        code=str(exc)
        if not code.replace("_","").isalnum() or len(code)>64:
            code="connector_failed"
        return finish(engine,key,run,"failed",code)
    except Exception:
        return finish(engine,key,run,"failed","unexpected_connector_failure")

def status(engine,*,stale_after_minutes=120,expected_keys=None):
    if type(stale_after_minutes) is not int or not 5<=stale_after_minutes<=1440:
        raise ValueError("invalid_staleness_threshold")
    guard(engine)
    with engine.connect() as conn:
        t=reflected(conn,"connector_state","connector_runs")
        s,r=t["connector_state"],t["connector_runs"]
        now=timestamp()
        output=[]
        expected=set(expected_keys) if expected_keys is not None else None
        for row in conn.execute(select(s)).mappings():
            if expected is not None and row["id"] not in expected:
                continue
            last=conn.execute(select(r).where(r.c.connector_id==row["id"]).order_by(r.c.started_at.desc(),r.c.id.desc()).limit(1)).mappings().first()
            stale=row["last_success"] is None or now-row["last_success"]>timedelta(minutes=stale_after_minutes)
            alert=stale or row["last_status"]=="failed" or bool(row["lease_until"] and row["lease_until"]<=now)
            output.append(dict(connector_id=row["id"],last_success=row["last_success"],status=row["last_status"],alert=alert,
                last_run=dict(last) if last else None))
        missing=len((expected or set())-{x["connector_id"] for x in output})
        return {"mode":"synthetic","alert":bool(missing) or not output or any(x["alert"] for x in output),"missing_expected_connectors":missing,"connectors":output}

def reconciliation(engine,reader,start_at,end_at):
    """Compare manifest coverage and active report windows; quality absence remains unknown."""
    guard(engine)
    a,b=window(start_at,end_at)
    output=[]
    with engine.connect() as conn:
        begin_read(conn)
        it=ingestion_tables(conn)
        for item,spec in reader.source.items.items():
            x,y=window(stamp(spec["start"]),stamp(spec["end"]))
            if x>=b or y<=a:
                continue
            kind=spec["kind"]
            external="graph:"+digest([reader.source.drive_id,item])
            head=head_for(conn,it,kind,external)
            fact=it[{"quality":"quality_observations","states":"machine_intervals","waste":"waste_reports"}[kind]]
            rows=list(conn.execute(select(fact).where(fact.c.source_id==head["id"])).mappings()) if head else []
            coverage="unverified_observation_coverage" if kind=="quality" else "missing"
            if kind!="quality" and rows:
                groups={}
                for row in rows:
                    groups.setdefault(row["equipment_id"],[]).append(row)
                complete=True
                for values in groups.values():
                    cursor=x
                    for row in sorted(values,key=lambda z:z["starts_at"]):
                        complete=complete and row["starts_at"]==cursor
                        cursor=row["ends_at"]
                    complete=complete and cursor==y
                coverage="complete_for_observed_equipment" if complete else "gap_or_overlap"
            output.append(dict(kind=kind,source_key=external,source_id=head["id"] if head else None,record_count=len(rows),coverage=coverage,
                starts_at=x.replace(tzinfo=timezone.utc),ends_at=y.replace(tzinfo=timezone.utc)))
    return {"mode":"synthetic","items":output}
