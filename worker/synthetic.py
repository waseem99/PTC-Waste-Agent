"""Invented in-memory reports. Only the disposable rehearsal creates a database."""
from contextlib import contextmanager
from datetime import timedelta, timezone
from hashlib import sha256
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from alembic import command
from alembic.config import Config
from backend.db import build_engine
from backend.ingestion.source_cadence import SourceCadences, due_since
from backend.ingestion.synthetic import json_bytes, waste_workbook
from backend.intelligence.common import write_tx, reflected
from backend.microsoft.graph import Source

MACHINES = tuple(f"DEMO-{i:02}" for i in range(1, 5))


class Fixture:
    def __init__(self, feed, start, end, fmt, payload):
        self.payload = payload
        self.source = Source("demo-" + feed, "demo-drive", {
            feed: dict(kind=feed, start=start.isoformat(), end=end.isoformat(), fmt=fmt)
        })

    def delta(self, checkpoint=None):
        revision = sha256(self.payload).hexdigest()
        rows = [{"id": key, "eTag": revision} for key in self.source.items]
        return ([] if revision == checkpoint else rows), revision

    def download(self, row):
        return row["eTag"], self.payload


def fixtures(now, state_minutes=None):
    def period(kind):
        minutes = SourceCadences().minutes(kind)
        end = due_since(now, minutes).replace(tzinfo=timezone.utc)
        return end - timedelta(minutes=minutes), end

    a, b = period("quality")
    quality = json_bytes([dict(id=f"q{i}", equipment=eq, defect="D-A", quantity=i,
                               timestamp=(b - timedelta(seconds=1)).isoformat())
                          for i, eq in enumerate(MACHINES, 1)])
    x, y = period("waste")
    waste = waste_workbook([dict(id=f"w{i}", equipment=eq, start=x.isoformat(), end=y.isoformat(),
                                 production=100, waste=i, reported_rate=i, tags={"D-A": i})
                            for i, eq in enumerate(MACHINES, 1)])
    sources = [Fixture("quality", a, b, "json", quality), Fixture("waste", x, y, "xlsx", waste)]
    if state_minutes is not None:
        if state_minutes not in (15,30,60):
            raise ValueError("state_cadence")
        end=due_since(now,state_minutes).replace(tzinfo=timezone.utc)
        start=end-timedelta(minutes=state_minutes)
        states=json_bytes([dict(id=f"s{i}-{k}",equipment=eq,start=left.isoformat(),end=right.isoformat(),state=state)
               for i,eq in enumerate(MACHINES,1)
               for k,(left,right,state) in enumerate([(start,start+timedelta(minutes=5),"RUN"),
                  (start+timedelta(minutes=5),end,"FAIL" if i%2 else "STOP")])])
        sources.append(Fixture("states",start,end,"json",states))
    return sources


def seed(engine):
    with write_tx(engine) as conn:
        tables = reflected(conn, "equipment", "defects")
        for name, codes in [("equipment", MACHINES), ("defects", ("D-A",))]:
            table = tables[name]
            existing = set(conn.execute(table.select().with_only_columns(table.c.id)).scalars())
            for code in codes:
                if code not in existing:
                    conn.execute(table.insert().values(id=code, code=code, name="Synthetic " + code))


@contextmanager
def sandbox():
    if os.environ.get("APP_MODE") != "synthetic" or "DATABASE_URL" in os.environ:
        raise ValueError("isolated_sandbox_required")
    with TemporaryDirectory() as tmp:
        url = "sqlite:///" + str(Path(tmp) / "review.db")
        # Alembic's repository env.py reads DATABASE_URL in this single-use process.
        os.environ["DATABASE_URL"] = url
        try:
            command.upgrade(Config("alembic.ini"), "head")
        finally:
            del os.environ["DATABASE_URL"]
        engine = build_engine(url)
        try:
            seed(engine)
            yield engine
        finally:
            engine.dispose()
