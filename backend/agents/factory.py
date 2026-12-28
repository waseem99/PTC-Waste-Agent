"""Bounded synthetic playback. Only the table definitions come from the host."""

from datetime import timedelta
from decimal import Decimal
from threading import Lock
from typing import Literal, get_args

from sqlalchemy import MetaData, create_engine, event
from sqlalchemy.pool import StaticPool

from backend.agents import studio, team
from backend.ingestion.fleet import PROFILES, START
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import json_bytes, waste_workbook
from backend.intelligence import cases, targets
from backend.intelligence.common import RuleError

Story = Literal["recovery", "failure", "recurrence", "watch"]
H = timedelta(hours=1)
BEGIN = START + 10 * H
POLICY = (2, 8, Decimal(4), Decimal(5))
FOCUS = "DEMO-03"
ROLES = {
    r: cases.Principal("demo-" + r, r, frozenset(PROFILES))
    for r in ("manager", "operator", "reviewer")
}


def reports(hour, story):
    """Generate one incremental report, four inspections and complete state coverage per line."""
    start = BEGIN + (hour - 1) * H
    batch = {"waste": [], "quality": [], "states": []}
    for i, eq in enumerate(PROFILES):
        # Rotate the elevated line between shifts when watching the unattended day.
        offset = (hour - 1) // 8 if story == "watch" else 0
        slot = (hour - 1) % 8
        base = PROFILES[eq][0]
        production = base + (0, 2, -3, 1, 0, -2, 3, 1)[slot]
        n = (
            (2, 2, 3, 3, 4, 6, 8, 9),
            (3, 2, 3, 2, 3, 3, 4, 3),
            (2, 3, 16, 2, 3, 2, 2, 2),
            (3, 4, 4, 3, 3, 4, 4, 3),
        )[(i - offset) % 4][slot]
        if (i - offset) % 4 == 2:
            if story == "failure" and hour >= 4:
                n = (12, 10, 11, 9, 8)[hour - 4]
            if story == "watch" and slot in (3, 4):
                n = 12 - slot
            if story == "recurrence" and hour >= 7:
                n = 14
        key = f"plant-{hour}-{i}"
        common = dict(
            equipment=eq, start=start.isoformat(), end=(start + H).isoformat()
        )
        batch["waste"].append(
            dict(
                **common,
                id=key,
                production=production,
                waste=n,
                reported_rate=round(100 * n / production, 6),
                tags={"D-A": n - 1, "D-B": 1},
            )
        )
        # Inspection quantities are independent sample counts.
        for q in range(4):
            batch["quality"].append(
                dict(
                    id=f"{key}-q{q}",
                    equipment=eq,
                    timestamp=(start + q * H / 4).isoformat(),
                    defect="D-A" if q % 2 == 0 else "D-B",
                    quantity=(max(1, n // 2) if q % 2 == 0 else 1),
                )
            )
        if n >= 8:
            for j, (a, b, state) in enumerate(
                ((0, 20, "RUN"), (20, 26, "FAIL"), (26, 60, "RUN"))
            ):
                batch["states"].append(
                    dict(
                        equipment=eq,
                        id=f"{key}-s{j}",
                        state=state,
                        start=(start + timedelta(minutes=a)).isoformat(),
                        end=(start + timedelta(minutes=b)).isoformat(),
                    )
                )
        else:
            batch["states"].append(dict(**common, id=key, state="RUN"))
    return batch


def memory(schema):
    db = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )

    @event.listens_for(db, "connect")
    def constraints(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    schema.create_all(db)
    with db.begin() as conn:
        for table, keys in (("equipment", PROFILES), ("defects", ["D-A", "D-B"])):
            conn.execute(
                schema.tables[table].insert(),
                [dict(id=k, name=k, code=k) for k in keys],
            )
    for eq in PROFILES:
        targets.publish_target(db, ROLES["manager"], eq, "waste_percent", 5, BEGIN)
    return db


class Timeline:
    """Each story owns a private memory database. Serve completed frames by value."""

    def __init__(self, schema, story):
        self.db = memory(schema)
        self.story = story
        self.frames = []
        self.hour = 0
        self.cid = None
        self.receipts = []
        self.hourly = []
        self.events = []

    def arrive(self):
        self.hour += 1
        end = BEGIN + self.hour * H
        batch = reports(self.hour, self.story)
        receipts = {}
        for kind, rows in batch.items():
            xlsx = kind == "waste"
            result = ingest(
                self.db,
                kind=kind,
                external_key=f"plant-{kind}-{self.hour}",
                revision="1",
                payload=waste_workbook(rows) if xlsx else json_bytes(rows),
                fmt="xlsx" if xlsx else "json",
            )
            if result.status != "accepted" or result.record_count != len(rows):
                raise RuleError("factory_report_rejected")
            receipts[kind] = dict(rows=result.record_count, source=result.source_id)
        self.receipts.append(receipts)
        totals = {}
        for r in batch["waste"]:
            eq = r["equipment"]
            (evaluation,) = targets.evaluate_window(
                self.db, ROLES["manager"], eq, end - H, end, as_of=end, max_age=H
            )
            if evaluation["status"] == "suppressed":
                raise RuleError("factory_evidence_unavailable")
            if eq == FOCUS and self.hour == 3:
                self.cid = evaluation["case_id"]
            totals[eq] = dict(
                production=r["production"],
                waste=r["waste"],
                rate=evaluation["value"],
                status=evaluation["status"],
                inspections=sum(
                    q["quantity"]
                    for q in batch["quality"]
                    if q["equipment"] == eq and q["defect"] == "D-A"
                ),
                stops=sum(
                    s["equipment"] == eq and s["state"] == "FAIL"
                    for s in batch["states"]
                ),
            )
        self.hourly.append(dict(at=end.isoformat(), lines=totals))
        self.events.append(
            dict(
                hour=self.hour,
                kind="arrival",
                lines=[k for k, v in totals.items() if v["status"] == "breach"],
            )
        )

    def change(self, role, version, op, **kwargs):
        cases.command(
            self.db, ROLES[role], self.cid, version, "rehearsal-" + op, op, **kwargs
        )
        self.events.append(dict(hour=self.hour, kind=op, role=role))

    def step(self, role, cv, version, op, **kwargs):
        body = studio.Step(
            equipment_id=FOCUS,
            role=role,
            case_id=self.cid,
            case_version=cv,
            version=version,
            operation=op,
            **kwargs,
        )
        studio.advance_studio(self.db, ROLES[role], FOCUS, body)
        self.events.append(dict(hour=self.hour, kind=op, role=role))

    def intervene(self):
        self.change("manager", 1, "assign", owner=ROLES["operator"].actor)
        self.change("operator", 2, "start")
        self.step("operator", 3, 0, "begin", tag="D-A", channel="1")
        self.step("operator", 3, 1, "physical")
        self.step("operator", 3, 2, "support", evidence="Training sample A1")
        self.change(
            "operator", 3, "record_action", note="Checked the training sample reference"
        )

    def resolve(self):
        prior = self.frames[-1]["case"]
        if prior["stage"] == "verify":
            report = prior["reports"][1]
            self.change("operator", 4, "submit_review")
            self.step(
                "reviewer",
                5,
                3,
                "attest",
                report_id=report,
                quality_pass=True,
                same_scope=True,
                evidence="Training sample A1",
            )
            self.change(
                "reviewer",
                5,
                "approve",
                note="Reviewed both follow-up reports",
                evidence_ref=report,
            )
        elif prior["stage"] == "escalate":
            self.change(
                "operator",
                4,
                "escalate",
                note="Training follow-up requires reassessment",
            )
        else:
            raise RuleError("factory_review_unavailable")

    def advance(self):
        frame = len(self.frames) + 1
        if self.story != "watch" and frame == 4:
            self.intervene()
        elif self.story != "watch" and frame == 7:
            self.resolve()
        else:
            self.arrive()
        data = team.read(self.db, "manager", config=POLICY)
        case = None
        if self.cid:
            task = next(
                t
                for t in data["command"]["lines"][FOCUS]["tasks"]
                if t["id"] == self.cid
            )
            case = {**task, "status": task["case_status"]}
        shift = self.hourly[(self.hour - 1) // 8 * 8 :]
        readings = [row for entry in shift for row in entry["lines"].values()]
        production = sum(row["production"] for row in readings)
        waste = sum(row["waste"] for row in readings)
        self.frames.append(
            dict(
                story=self.story,
                frame=frame,
                hour=self.hour,
                team=data,
                shift=dict(
                    production=production,
                    waste=waste,
                    rate=round(100 * waste / production, 4),
                    breaches=sum(row["status"] == "breach" for row in readings),
                ),
                case=case,
                receipts=self.receipts.copy(),
                hourly=self.hourly.copy(),
                events=self.events.copy(),
            )
        )


class Factory:
    def __init__(self, host):
        self.host = host
        self.timelines = {}
        self.locks = {story: Lock() for story in get_args(Story)}

    def read(self, story, frame):
        if self.host.dialect.name != "sqlite" or story not in self.locks:
            raise RuleError("forbidden")
        limit = 24 if story == "watch" else 10
        if type(frame) is not int or not 1 <= frame <= limit:
            raise RuleError("invalid_factory_frame")
        with self.locks[story]:
            if story not in self.timelines:
                schema = MetaData()
                schema.reflect(bind=self.host)
                self.timelines[story] = Timeline(schema, story)
            timeline = self.timelines[story]
            try:
                while len(timeline.frames) < frame:
                    timeline.advance()
                    if len(timeline.frames) == limit:
                        timeline.db.dispose()
                return timeline.frames[frame - 1]
            except Exception:
                # Never present a partial batch. Rebuild from generated inputs on retry.
                del self.timelines[story]
                timeline.db.dispose()
                raise
