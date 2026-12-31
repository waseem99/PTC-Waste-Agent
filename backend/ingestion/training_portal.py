"""Simulated report portal and offline driver. No network or filesystem access."""

from dataclasses import dataclass
from hashlib import sha256
from typing import Protocol

from backend.ingestion import adapters, retrieval
from backend.ingestion.fleet import PROFILES, START
from backend.ingestion.synthetic import json_bytes
from backend.intelligence.common import RuleError


@dataclass(frozen=True)
class Ticket:
    kind: str
    hour: int
    fmt: str
    token: str


class Portal(Protocol):
    def catalog(self) -> dict[str, str]: ...
    def request(self, report: str, hour: int) -> Ticket: ...
    def status(self, ticket: Ticket) -> str: ...
    def receive(self, ticket: Ticket) -> retrieval.Export: ...


class Driver:
    """Implements retrieval.Driver. Bind each request to the exact source and window."""

    def __init__(self, portal: Portal):
        self.portal = portal
        self.polls: dict[str, int] = {}

    def download(self, kind, hour):
        if kind not in retrieval.FORMATS or type(hour) is not int or not 0 <= hour < 40:
            raise RuleError("invalid_export_request")
        routes = self.portal.catalog()
        if not routes.get(kind) or list(routes.values()).count(routes[kind]) != 1:
            raise RuleError("ambiguous_report")
        ticket = self.portal.request(routes[kind], hour)
        if (ticket.kind, ticket.hour, ticket.fmt) != (
            kind,
            hour,
            retrieval.FORMATS[kind],
        ) or not ticket.token:
            raise RuleError("wrong_export_ticket")
        for _ in range(3):
            self.polls[kind] = self.polls.get(kind, 0) + 1
            status = self.portal.status(ticket)
            if status == "pending":
                continue
            if status == "delayed":
                raise FileNotFoundError()
            if status != "ready":
                raise RuleError("export_refused")
            return self.portal.receive(ticket)
        raise TimeoutError()


class FixturePortal:
    """A single report window. A delayed export requires a later simulated cutoff."""

    def __init__(self, hour, batch, delayed=False):
        self.hour, self.batch, self.delayed = hour, batch, delayed
        self.jobs = {}

    def catalog(self):
        return {"waste": "W01", "quality": "Q02", "states": "S03"}

    def request(self, report, hour):
        if hour != self.hour or report not in self.catalog().values():
            raise FileNotFoundError()
        kind = next(k for k, v in self.catalog().items() if v == report)
        ticket = Ticket(kind, hour, retrieval.FORMATS[kind], f"{report}-{hour}")
        self.jobs[ticket] = 0
        return ticket

    def status(self, ticket):
        self.jobs[ticket] += 1
        if self.delayed and ticket.kind == "quality":
            return "delayed"
        return "pending" if self.jobs[ticket] == 1 else "ready"

    def receive(self, ticket):
        if self.jobs.get(ticket, 0) < 2 or (self.delayed and ticket.kind == "quality"):
            raise RuleError("unavailable_export")
        pack = retrieval.fixture_book if ticket.kind == "waste" else json_bytes
        payload = pack(self.batch[ticket.kind])
        return retrieval.Export(payload, sha256(payload).hexdigest())


def intervals(item, hour):
    """Unlike the simple collection fixture, a line can stop inside an hour."""
    try:
        rows = adapters.parse("states", item.content, "json", adapters.Mapping(), [])
    except adapters.Invalid:
        raise RuleError("invalid_export") from None
    start = START.replace(tzinfo=None) + hour * retrieval.H
    if {r["equipment_code"] for r in rows} != set(PROFILES):
        raise RuleError("incomplete_export")
    for eq in PROFILES:
        cursor = start
        for r in sorted(
            (r for r in rows if r["equipment_code"] == eq), key=lambda r: r["starts_at"]
        ):
            if cursor != r["starts_at"] or r["state"] not in ("RUN", "FAIL"):
                raise RuleError("incomplete_export")
            cursor = r["ends_at"]
        if cursor != start + retrieval.H:
            raise RuleError("incomplete_export")
    return rows


def read(portal, hour, allow_delay=False):
    driver = Driver(portal)
    tables, receipts = {}, {}
    for kind in retrieval.FORMATS:
        try:
            item = retrieval.fetch(driver, kind, hour)
        except RuleError as exc:
            if not (allow_delay and kind == "quality" and str(exc) == "export_missing"):
                raise
            receipts[kind] = dict(status="delayed", polls=driver.polls.get(kind, 0))
            continue
        rows = (
            intervals(item, hour)
            if kind == "states"
            else retrieval.validate(kind, item, hour, adapters.Mapping())
        )
        if kind == "waste" and any(
            sum(t["quantity"] for t in row["tags"]) != row["waste"] for row in rows
        ):
            raise RuleError("invalid_counts")
        tables[kind] = rows
        receipts[kind] = dict(
            status="received",
            rows=len(rows),
            source=item.checksum,
            polls=driver.polls[kind],
        )
    return tables, receipts
