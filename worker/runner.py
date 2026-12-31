"""Bounded feed orchestration. No raw connector exceptions or IDs in output."""
from datetime import timezone
from time import monotonic, sleep

from sqlalchemy import func, select

from backend.ingestion.adapters import Mapping, parse
from backend.ingestion.runtime import tables, FACTS
from backend.ingestion.source_cadence import SourceCadences, due_since, freshness
from backend.intelligence.common import begin_read, digest, guard_write
from backend.microsoft.graph import GraphError
from backend.microsoft.pipeline import configuration, sync

FEEDS = ("quality", "waste", "states")


def select_feed(readers, feed):
    if feed not in FEEDS or not 1 <= len(readers) <= 20:
        raise ValueError("invalid_feed")
    selected = []
    aliases, items = set(), set()
    for reader in readers:
        configuration(reader)
        source = reader.source
        kinds = {spec["kind"] for spec in source.items.values()}
        physical = {(source.drive_id, item) for item in source.items}
        if (len(kinds) != 1 or not kinds.issubset(FEEDS) or source.alias in aliases
                or physical & items):
            raise ValueError("independent_manifest_required")
        aliases.add(source.alias)
        items.update(physical)
        if kinds == {feed}:
            selected.append(reader)
    if not selected or len(items) > 2000:
        raise ValueError("invalid_batch")
    return selected


def validate(readers, feed):
    machines = set()
    for reader in select_feed(readers, feed):
        rows, _ = reader.delta()
        for row in rows:
            spec = reader.source.items[row["id"]]
            _, payload = reader.download(row)
            facts = parse(feed, payload, spec["fmt"], Mapping(), [])
            if feed=="states":
                from backend.microsoft.pipeline import check_states, stamp, window
                check_states(facts, *window(stamp(spec["start"]),stamp(spec["end"])))
            machines.update(fact["equipment_code"] for fact in facts)
    return dict(status="success", machines=len(machines), accepted=0)


def evidence(engine, selected, feed, now, minutes):
    # Restrict freshness to current revisions of selected sources. An empty delta
    # is not proof of a new observation. A missing machine remains unknown.
    keys = ["graph:" + digest([r.source.drive_id, key]) for r in selected for key in r.source.items]
    with engine.connect() as conn:
        begin_read(conn)
        t = tables(conn)
        fact = t[FACTS[feed]]
        heads = t["source_heads"]
        at = fact.c.observed_at if feed == "quality" else fact.c.ends_at
        query = select(fact.c.equipment_id, func.max(at)).join(
            heads, heads.c.source_id == fact.c.source_id
        ).where(heads.c.source_kind == feed, heads.c.external_key.in_(keys)).group_by(fact.c.equipment_id)
        clocks = [dt.replace(tzinfo=timezone.utc) for _, dt in conn.execute(query)]
    states = [freshness(minutes, dt, now)["status"] for dt in clocks]
    return len(clocks), len(clocks) == 4 and all(s == "within_cadence" for s in states)


class Deadline:
    def __init__(self):
        self.end = monotonic() + 540

    def check(self, delay=0):
        if monotonic() + delay >= self.end:
            raise GraphError("deadline_exceeded")

    def wait(self, delay):
        self.check(delay)
        sleep(delay)


def execute(engine, readers, feed, now, budget=None, *, state_minutes=None):
    guard_write(engine, "ingestion")
    selected = select_feed(readers, feed)
    if feed=="states":
        if engine.dialect.name!="sqlite" or type(state_minutes) is not int or state_minutes not in (15,30,60):
            raise ValueError("state_cadence_unconfirmed")
        minutes=state_minutes
    else:
        minutes=SourceCadences().minutes(feed)
    cutoff = due_since(now, minutes)
    budget = budget or Deadline()
    counts = dict(accepted=0, duplicates=0, rejected=0, busy=0, failed=0, skipped=0)
    for reader in selected:
        budget.check()
        try:
            record = sync(engine, reader, due_since=cutoff, worker_feed=feed, check=budget.check)
        except GraphError as exc:
            counts["busy" if str(exc) == "connector_busy" else "failed"] += 1
            continue
        for key in ("accepted", "duplicates", "rejected"):
            counts[key] += record.get(key, 0)
        if record["status"] == "not_due":
            counts["skipped"] += 1
        elif record["status"] != "success":
            counts["failed"] += 1
    machines, fresh = evidence(engine, selected, feed, now, minutes)
    status = "failed" if counts["failed"] else "success"
    if counts["busy"] + counts["skipped"] == len(selected):
        status = "busy" if counts["busy"] else "not_due"
    return dict(status=status, machines=machines, fresh=fresh, **counts)
