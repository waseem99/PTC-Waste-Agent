"""Generated workbook sources and a Graph transport confined to memory."""

from datetime import datetime, timedelta, timezone
from functools import lru_cache
from hashlib import sha256
from io import BytesIO
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import re
import httpx
from openpyxl import Workbook
from backend.ingestion.fleet import PROFILES
from backend.microsoft.graph import GraphReader, Source
from .ledger import Job, MINUTE, mapping, schedule

START = datetime(2020, 3, 1, 10, tzinfo=timezone.utc)
END = START + 180 * MINUTE
CLOCK = {"quality": 15, "waste": 60, "states": 60}
SCENARIOS = ("complete", "missing", "recovered", "invalid", "persistent", "sparse")
DAY = timedelta(days=1)


def jobs(short=False, minutes=60):
    horizon = END
    return [
        Job("history", horizon - (3 if short else 30) * DAY, horizon),
        *schedule(START, END, {**CLOCK, "waste": minutes, "states": minutes}),
    ]


def rows(job, persistent=False):
    for i, m in enumerate(PROFILES, 1):
        h = (job.start - START) // (60 * MINUTE)
        if job.feed == "history":
            for d in range((job.end - job.start).days):
                a = job.start + DAY * d
                yield m, a, a + 60 * MINUTE, 200 + 5 * (d % 4), i + 4 + d % 5
        elif job.feed == "states":
            for a, b, k in [
                (0, 15, "RUN"),
                (15, 20, "PLANNED"),
                (20, 55, "RUN"),
                (55, 70, "UNPLANNED"),
                (70, 180, "RUN"),
            ]:
                left = max(job.start, START + a * MINUTE)
                right = min(job.end, START + b * MINUTE)
                if left < right:
                    yield m, left, right, k
        elif job.feed == "waste":
            # Invent quarter-level readings first. Never split an imported hourly total.
            made = ((44, 50, 51, 55), (60, 52, 68, 60), (50, 45, 40, 45))[h]
            rejects = (
                (3, 4, 5, i),
                (2, 3, 3, i),
                (6, 6, 5, i) if persistent else (1, 1, 2, i),
            )[h]
            slot = job.start.minute // 15
            width = (job.end - job.start) // (15 * MINUTE)
            yield (
                m,
                job.start,
                job.end,
                sum(made[slot : slot + width]),
                sum(rejects[slot : slot + width]),
            )
        else:
            yield (
                m,
                job.start,
                job.end,
                50 + job.start.minute // 3,
                (3, 2, 5 if persistent else 1)[h],
                int(i == 3 or job.start.minute == 0),
            )


@lru_cache(maxsize=96)
def export(job, persistent=False):
    book = Workbook()
    ws = book.active
    ws.title = job.feed
    ws.append(list(mapping()[job.feed]["columns"]))
    for machine, a, b, *values in rows(job, persistent):
        ws.append([machine, a.isoformat(), b.isoformat(), *values])
    dest = BytesIO()
    book.save(dest)
    # An identical retried download must have the same fingerprint across restarts.
    out = BytesIO()
    with ZipFile(dest) as src, ZipFile(out, "w") as frozen:
        for name in src.namelist():
            data = src.read(name)
            if name == "docProps/core.xml":
                data = re.sub(rb"\d{4}-\d\d-\d\dT[^<]+", b"2020-01-01T00:00:00Z", data)
            frozen.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    return out.getvalue()


def source(payloads):
    """Use the existing read-only downloader against a mock drive, never a tenant."""

    def respond(req):
        parts = req.url.path.split("/")
        content = parts[-1] == "content"
        key = parts[-2] if content else parts[-1]
        if key not in payloads:
            return httpx.Response(404)
        raw = payloads[key]
        if content:
            return httpx.Response(200, content=raw)
        return httpx.Response(
            200, json=dict(id=key, eTag=sha256(raw).hexdigest(), size=len(raw), file={})
        )

    client = httpx.Client(transport=httpx.MockTransport(respond), trust_env=False)
    reader = GraphReader(
        client,
        lambda: "fixture",
        Source("training", "demo", dict.fromkeys(payloads, {})),
        ["example.sharepoint.com"],
    )

    def download(job):
        key = job.key
        if key not in payloads:
            raise FileNotFoundError()
        checksum = sha256(payloads[key]).hexdigest()
        _, data = reader.download(dict(id=key, eTag=checksum, file={}))
        return data, checksum

    return client, download
