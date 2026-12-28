"""Resumable, offline training imports. No arbitrary files, URLs or credentials."""

import argparse
from collections import Counter
from datetime import timedelta
import json
import time

from sqlalchemy import select, func

from backend.db import build_engine
from backend.ingestion import retrieval, runtime
from backend.ingestion.fleet import PROFILES, START
from backend.intelligence.cases import audit
from backend.intelligence.common import RuleError, reflected, write_tx, begin_read

ALTERNATES = {"waste": "rejects", "quality": "samples", "states": "events"}
EXPECTED = {"waste": 4, "quality": 16, "states": 4}
DEFAULT = "waste=waste,quality=quality,states=states"
EVENT = "practice_download"
ACTOR = "training-retriever"


def routes(text):
    pairs = [part.split("=") for part in text.split(",")]
    if len(pairs) != 3 or any(len(pair) != 2 for pair in pairs):
        raise RuleError("invalid_training_routes")
    result = dict(pairs)
    if set(result) != set(EXPECTED) or any(
        src not in (k, ALTERNATES[k]) for k, src in result.items()
    ):
        raise RuleError("invalid_training_routes")
    return result


class Routed(retrieval.Simulator):
    def __init__(self, story, route_text, interrupt=None):
        super().__init__(story)
        self.sources = routes(route_text)
        self.interrupt = interrupt
        self.attempts = Counter()

    def equipment(self, kind, eq):
        if self.sources[kind] == kind:
            return eq
        return self.sources[kind].upper() + "-" + eq[-2:]

    def download(self, kind, hour):
        self.attempts[kind] += 1
        if self.interrupt == kind:
            raise ConnectionError()
        return super().download(kind, hour)


def contiguous(conn, tables, kind, cursor):
    """Check the whole short fixture. Matching high-water marks can hide holes."""
    f = tables[runtime.FACTS[kind]]
    quality = kind == "quality"
    start = f.c.observed_at if quality else f.c.starts_at
    end = start if quality else f.c.ends_at
    query = (
        runtime.active_facts(tables, kind)
        .with_only_columns(f.c.equipment_id, start, end)
        .order_by(f.c.equipment_id, start)
    )
    first = START.replace(tzinfo=None)
    expected = dict.fromkeys(PROFILES, first)
    for eq, left, right in conn.execute(query):
        if quality:
            right = left + timedelta(minutes=15)
        if expected.get(eq) != left or right <= left:
            return False
        if kind == "waste" and right - left != timedelta(hours=1):
            return False
        expected[eq] = right
    return set(expected.values()) == {first + timedelta(hours=cursor)}


def checkpoint(conn):
    tables = reflected(
        conn, "audit_events", "source_heads", "source_versions", *runtime.FACTS.values()
    )
    a, h, v = (tables[k] for k in ("audit_events", "source_heads", "source_versions"))
    events = conn.execute(
        select(a.c.event_type, a.c.created_at, a.c.detail)
        .where(
            a.c.actor == ACTOR, a.c.event_type.in_([EVENT, "synthetic_export_received"])
        )
        .order_by(a.c.created_at.desc(), a.c.id.desc())
    )
    receipts = {}
    journal = []
    issues = []
    for typ, at, raw in events:
        item = json.loads(raw)
        hour = item["hour"]
        if typ == EVENT:
            if len(journal) < 18:
                journal.append(dict(at=at.isoformat() + "Z", **item))
        elif hour in receipts:
            issues.append("duplicate_receipt")
        else:
            receipts[hour] = item["files"]
    cursor = 16 + len(receipts)
    if set(receipts) != set(range(16, cursor)) or cursor > 40:
        issues.append("receipt_gap")
    heads = {
        (kind, key): (ident, checksum)
        for kind, key, ident, checksum in conn.execute(
            select(h.c.source_kind, h.c.external_key, v.c.id, v.c.sha256)
            .join(v, h.c.source_id == v.c.id)
            .where(
                h.c.external_key.like("training-%"), v.c.validation_status == "valid"
            )
        )
    }
    if len(heads) != 3 * len(receipts):
        issues.append("incomplete_batch")
    feeds = []
    for kind, table in runtime.FACTS.items():
        f = tables[table]
        cut = f.c.observed_at if kind == "quality" else f.c.ends_at
        totals = conn.execute(
            runtime.active_facts(tables, kind)
            .with_only_columns(f.c.equipment_id, func.max(cut), func.count())
            .group_by(f.c.equipment_id)
        ).all()
        ends = [
            dt + timedelta(minutes=15) if kind == "quality" else dt
            for _, dt, _ in totals
        ]
        aligned = (
            bool(ends)
            and {eq for eq, _, _ in totals} == set(PROFILES)
            and set(ends) == {START.replace(tzinfo=None) + timedelta(hours=cursor)}
        )
        if not aligned:
            issues.append(kind + "_cutoff")
        elif not contiguous(conn, tables, kind, cursor):
            aligned = False
            issues.append(kind + "_gap")
        counts = dict(
            conn.execute(
                select(f.c.source_id, func.count()).group_by(f.c.source_id)
            ).all()
        )
        for hour, files in receipts.items():
            entry = files.get(kind, {})
            if (
                heads.get((kind, f"training-{hour}-{kind}"))
                != (entry.get("source"), entry.get("sha256"))
                or entry.get("rows") != EXPECTED[kind]
                or counts.get(entry.get("source")) != EXPECTED[kind]
            ):
                issues.append(kind + "_receipt")
        feeds.append(
            dict(
                kind=kind,
                rows=sum(n for _, _, n in totals),
                lines=len(totals),
                cutoff=min(ends).isoformat() + "Z" if ends else None,
                aligned=aligned,
            )
        )
    return dict(
        next_hour=None if issues or cursor >= 40 else cursor,
        complete=not issues and cursor == 40,
        accepted=len(receipts),
        issues=sorted(set(issues)),
        feeds=feeds,
        journal=journal,
    )


def monitor(engine, role):
    if role not in {"manager", "reviewer"} or engine.dialect.name != "sqlite":
        raise RuleError("forbidden")
    with engine.connect() as conn:
        begin_read(conn)
        result = checkpoint(conn)
    try:
        retrieval.require_local(engine)
        enabled = True
    except RuleError:
        enabled = False
    return dict(**result, enabled=enabled)


def record(engine, hour, driver, status, interval):
    with write_tx(engine, purpose="ingestion") as conn:
        audit(
            conn,
            reflected(conn, "audit_events"),
            None,
            ACTOR,
            EVENT,
            dict(
                hour=hour,
                status=status,
                attempts=dict(driver.attempts),
                sources=driver.sources,
                story=driver.story,
                interval=interval,
            ),
        )


def run(
    engine, until, interval=3600, story="recover", route_text=DEFAULT, interrupt=None
):
    retrieval.require_local(engine)
    if (
        type(until) is not int
        or not 17 <= until <= 40
        or type(interval) is not int
        or not 1 <= interval <= 3600
        or interrupt is not None
        and interrupt not in EXPECTED
    ):
        raise RuleError("invalid_training_schedule")
    driver = Routed(story, route_text, interrupt)
    while True:
        snapshot = monitor(engine, "manager")
        if snapshot["issues"]:
            raise RuleError("reconciliation_required")
        hour = snapshot["next_hour"]
        if hour is None or hour >= until:
            return
        driver.attempts.clear()
        record(engine, hour, driver, "started", interval)
        try:
            batch = retrieval.collect(engine, hour, driver)
        except RuleError as exc:
            record(engine, hour, driver, str(exc), interval)
            raise
        record(engine, hour, driver, batch["status"], interval)
        yield batch
        if hour + 1 >= until:
            return
        time.sleep(interval)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--until", type=int, required=True, help="Exclusive fixture hour, 17–40"
    )
    parser.add_argument("--seconds", type=int, default=3600)
    parser.add_argument("--story", choices=["recover", "persist"], default="recover")
    parser.add_argument("--routes", default=DEFAULT)
    parser.add_argument("--interrupt", choices=list(EXPECTED))
    args = parser.parse_args()
    engine = build_engine()
    try:
        for receipt in run(
            engine, args.until, args.seconds, args.story, args.routes, args.interrupt
        ):
            print(json.dumps(receipt), flush=True)
        print(json.dumps(monitor(engine, "manager")), flush=True)
    except RuleError as exc:
        raise SystemExit(str(exc)) from None
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
