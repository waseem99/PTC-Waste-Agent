"""Synthetic scheduler through the real checkpoint/lease pipeline, no live access."""
import os
from backend.ingestion.source_cadence import SourceCadences, due_since
from backend.microsoft.graph import GraphError
from backend.microsoft.pipeline import configuration, sync


def tick(engine,readers,*,cadences,now):
    if os.getenv("APP_MODE","synthetic")!="synthetic" or engine.dialect.name!="sqlite":
        raise GraphError("scheduled_review_requires_synthetic_sqlite")
    if not isinstance(cadences,SourceCadences) or not isinstance(readers,list) or not 1<=len(readers)<=20:
        raise GraphError("invalid_scheduled_sources")
    plan=[]
    keys=set()
    items=set()
    for reader in readers:
        key=configuration(reader)
        kinds={s["kind"] for s in reader.source.items.values()}
        # A shared delta cursor must never be advanced for an item skipped on cadence.
        if len(kinds)!=1 or key in keys:
            raise GraphError("independent_source_manifest_required")
        kind=next(iter(kinds))
        physical={(reader.source.drive_id,item) for item in reader.source.items}
        if physical & items:
            raise GraphError("duplicate_source_item")
        items.update(physical)
        keys.add(key)
        plan.append((reader,kind,due_since(now,cadences.minutes(kind))))
    outcomes=[]
    for reader,kind,cutoff in plan:
        if cutoff is None:
            outcome="cadence_unconfirmed"
        else:
            try:
                outcome=sync(engine,reader,due_since=cutoff)["status"]
            except Exception:
                outcome="failed"
        outcomes.append({"kind":kind,"status":outcome})
    return {"mode":"synthetic_cadence_review","status":"failed" if any(r["status"]=="failed" for r in outcomes) else "success",
            "sources":outcomes,"production_authorized":False}
