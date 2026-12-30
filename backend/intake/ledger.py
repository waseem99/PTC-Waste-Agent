"""Explicit workbook mappings and an independent, replay-safe training ledger."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from backend.ingestion import adapters
from backend.ingestion.fleet import PROFILES
from backend.microsoft.graph import GraphError

FIELDS = {
    "waste": ("production", "waste"),
    "quality": ("sample", "a", "b"),
    "states": ("state",),
    "history": ("production", "waste"),
}
BASE = ("machine", "start", "end")
MINUTE = timedelta(minutes=1)


def require(test, reason):
    if not test:
        raise ValueError(reason)


@dataclass(frozen=True)
class Job:
    feed: str
    start: datetime
    end: datetime

    @property
    def key(self):
        return (
            self.feed
            + "_"
            + self.start.strftime("%Y%m%dT%H%M")
            + "_"
            + self.end.strftime("%Y%m%dT%H%M")
        )


def schedule(start, cutoff, minutes):
    """Emit completed buckets only. Reuse the previous anchor after an interruption."""
    require(
        start.utcoffset() == cutoff.utcoffset() == timedelta()
        and not any((start.second, start.microsecond, start.minute))
        and start < cutoff <= start + timedelta(days=1),
        "clock",
    )
    require(set(minutes) == {"quality", "states", "waste"}, "feeds")
    jobs = []
    for feed, width in minutes.items():
        require(type(width) is int and width in (15, 30, 60), "cadence")
        for i in range(int((cutoff - start) // (width * MINUTE))):
            a = start + i * width * MINUTE
            jobs.append(Job(feed, a, a + width * MINUTE))
    return sorted(jobs, key=lambda j: (j.end, j.feed))


def mapping():
    return {
        f: dict(sheet=f, columns={name: name for name in BASE + fields})
        for f, fields in FIELDS.items()
    }


def instant(raw):
    return adapters.moment(raw, "time").replace(tzinfo=timezone.utc)


def validate(job, content, layout):
    require(0 < len(content) <= adapters.MAX_BYTES, "size")
    spec = layout[job.feed]
    columns = spec["columns"]
    require(
        set(columns) == set(BASE + FIELDS[job.feed])
        and len(set(columns.values())) == len(columns),
        "mapping",
    )
    book = adapters.workbook(content)
    try:
        require(
            book.sheetnames == [spec["sheet"]] and book.active.sheet_state == "visible",
            "sheet",
        )
        notes = []
        table = adapters.sheet_rows(
            book, spec["sheet"], list(columns.values()), [], notes
        )
        require(not notes, "unexpected_columns")
    finally:
        book.close()
    groups = defaultdict(list)
    for _, record in table:
        row = {k: record[v] for k, v in columns.items()}
        machine = row["machine"]
        require(machine in PROFILES, "machine")
        a, b = instant(row["start"]), instant(row["end"])
        require(job.start <= a < b <= job.end, "range")
        data = {}
        for k in FIELDS[job.feed]:
            if k == "state":
                require(row[k] in ("RUN", "PLANNED", "UNPLANNED"), "state")
                data[k] = row[k]
            else:
                data[k] = adapters.count(row[k], k)
                require(data[k] <= 10**9, "count")
        if "production" in data:
            require(data["waste"] <= data["production"], "production")
        if "sample" in data:
            require(data["a"] + data["b"] <= data["sample"], "sample")
        groups[machine].append(dict(start=a.isoformat(), end=b.isoformat(), **data))
    require(set(groups) == set(PROFILES), "incomplete_fleet")
    for rows in groups.values():
        rows.sort(key=lambda x: x["start"])
        cursor = job.start
        for r in rows:
            a, b = instant(r["start"]), instant(r["end"])
            if job.feed == "history":
                # The history is a single comparable hour per day.
                require(a == cursor and b - a == timedelta(hours=1), "history_gap")
                cursor += timedelta(days=1)
            else:
                require(a == cursor, "gap_or_overlap")
                cursor = b
        require(cursor == job.end, "coverage")
    return dict(groups)


def init(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS intake (id TEXT PRIMARY KEY, fingerprint TEXT, facts TEXT);
    CREATE TABLE IF NOT EXISTS trace (seq INTEGER PRIMARY KEY, job TEXT, attempt INTEGER, outcome TEXT);
    """)


def ingest(db, job, download, layout, wait, attempts=3):
    """Transport returns immutable bytes and the expected SHA-256. No client paths."""
    require(type(attempts) is int and 1 <= attempts <= 4, "attempt_limit")
    for n in range(1, attempts + 1):
        retry = False
        try:
            raw, expected = download(job)
            require(sha256(raw).hexdigest() == expected, "checksum")
            facts = validate(job, raw, layout)
            fingerprint = sha256(
                raw + json.dumps(layout[job.feed], sort_keys=True).encode()
            ).hexdigest()
            with db:
                db.execute(
                    "INSERT OR IGNORE INTO intake VALUES (?,?,?)",
                    (job.key, fingerprint, json.dumps(facts)),
                )
                added = db.execute("SELECT changes()").fetchone()[0]
                saved = db.execute(
                    "SELECT fingerprint FROM intake WHERE id=?", (job.key,)
                ).fetchone()[0]
                result = (
                    "accepted"
                    if added
                    else "duplicate"
                    if saved == fingerprint
                    else "conflict"
                )
                db.execute(
                    "INSERT INTO trace(job,attempt,outcome) VALUES(?,?,?)",
                    (job.key, n, result),
                )
            return result
        except (FileNotFoundError, TimeoutError, ConnectionError, GraphError):
            retry = n < attempts
            result = "retry" if retry else "unavailable"
        except (ValueError, KeyError, TypeError, OverflowError):
            result = "rejected"
        with db:
            db.execute(
                "INSERT INTO trace(job,attempt,outcome) VALUES(?,?,?)",
                (job.key, n, result),
            )
        if not retry:
            return result
        wait(2 ** (n - 1))


def read(db, job):
    # Withhold conflicting or rejected revisions until independently reconciled.
    conflict = db.execute(
        "SELECT 1 FROM trace WHERE job=? AND outcome IN ('conflict','rejected')",
        (job.key,),
    ).fetchone()
    row = db.execute("SELECT facts FROM intake WHERE id=?", (job.key,)).fetchone()
    return json.loads(row[0]) if row and not conflict else None
