"""Private simulation service. No demo DB, external model, production write or role switch."""

import asyncio
import time
import base64
import hashlib
import json
import os
import re
import secrets
import sqlite3
from contextlib import closing, asynccontextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, Request, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from backend.ingestion.native_review import ReviewError, require
from backend.security import SecurityMiddleware
from .catalog import (
    parse,
    rank,
    select,
    benchmark,
    evaluate,
    scenario,
    answer,
    verdict,
    norm,
)


class Sample(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    production: int = Field(gt=0, le=10000000)
    sample: int = Field(gt=0, le=10000000)
    waste: int = Field(ge=0, le=10000000)
    defects: int = Field(ge=0, le=10000000)


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    op: Literal[
        "stage",
        "accept",
        "reject",
        "begin",
        "check",
        "observe",
        "complete",
        "recover",
        "verify",
        "return",
        "escalate",
    ]
    version: int = Field(ge=0)
    token: str = Field(pattern=r"^[a-zA-Z0-9-]{16,64}$")
    focus: Literal["", "waste", "quality"] = ""
    stream: Literal["normal", "late", "persistent"] = "normal"
    machine: str = Field("", max_length=40)
    channel: int = Field(0, ge=0, le=2)
    family: str = Field("", max_length=500)
    row: int = Field(0, ge=0)
    case: str = Field("", max_length=48)
    value: str = Field("", max_length=36)
    unit: str = Field("", max_length=20)
    readings: list[Sample] = Field(default_factory=list, max_length=3)
    outer: str = Field("", max_length=24)
    file: str = Field("", max_length=61000)
    revision: str = Field("", max_length=64)


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    case: str = Field(max_length=48)
    question: str = Field(min_length=1, max_length=320)
    version: int


def init(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS current(id INTEGER PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS events(version INTEGER PRIMARY KEY, actor TEXT, token TEXT UNIQUE, fingerprint TEXT, stamp TEXT, operation TEXT, ref TEXT, item TEXT, action INTEGER, observation TEXT);
    """)
    db.execute(
        "INSERT OR IGNORE INTO current VALUES(1,?)",
        (json.dumps(dict(version=0, rev="", draft=None, cases=[])),),
    )
    db.commit()


def read(db):
    return json.loads(db.execute("SELECT data FROM current WHERE id=1").fetchone()[0])


def load(db, rev):
    return (
        json.loads(
            db.execute("SELECT data FROM books WHERE id=?", (rev,)).fetchone()[0]
        )
        if rev
        else {"rows": []}
    )


def diff(a, b):
    def rows(book):
        return {r["id"]: r for r in book["rows"]}

    x, y = rows(a), rows(b)
    return dict(
        added=sorted(y.keys() - x.keys()),
        removed=sorted(x.keys() - y.keys()),
        changed=sorted(i for i in x.keys() & y.keys() if x[i] != y[i]),
    )


def initial(db, policy, raw):
    book = parse(raw, policy)
    with db:
        db.execute("BEGIN IMMEDIATE")
        state = read(db)
        if state["rev"] == book["rev"]:
            return
        require(state["version"] == 0, "use_staging")
        db.execute("INSERT INTO books VALUES(?,?)", (book["rev"], json.dumps(book)))
        state.update(rev=book["rev"], version=1)
        db.execute("UPDATE current SET data=?", (json.dumps(state),))
        db.execute(
            "INSERT INTO events(version,actor,stamp,operation,ref) VALUES(1,'bootstrap',?,'preview',?)",
            (now(), book["rev"]),
        )


def now():
    return datetime.now(timezone.utc).isoformat()


def group(c):
    return (c["rev"], c["machine"], c["channel"], c["family"])


def receipt(c):
    return next(
        (
            e
            for e in reversed(c.get("journal", []))
            if e["op"] == "complete"
            and e["row"] == c["row"]
            and e.get("correction", {}).get("rev") == c["rev"]
        ),
        None,
    )


def measurement(r, t):
    """Use the same rule for the initial observation and its recheck."""
    rule = r["rule"]
    require(r["paired"] or not t.outer, "unexpected_outer")
    require(rule["kind"] != "check" or not t.unit, "unexpected_unit")
    result = evaluate(rule, t.value, t.unit)
    reading = dict(row=t.row, value=t.value, unit=t.unit, result=result)
    if r["paired"]:
        pair = (result, evaluate(rule, t.outer, t.unit))
        reading.update(
            inner=t.value,
            outer=t.outer,
            value="Inner " + t.value + " / Outer " + (t.outer or "missing"),
            result="unknown"
            if "unknown" in pair
            else "deviation"
            if "deviation" in pair
            else "standard",
        )
    return reading


def correction(c, r, t):
    require(c.get("focus") and c["status"] == "Deviation", "invalid_step")
    before = c["history"][-1] if c["history"] else None
    require(
        before
        and before["row"] == t.row
        and before["result"] in ("deviation", "due")
        and before["unit"] == r["rule"].get("unit", "")
        and r["action"].strip(),
        "missing_deviation_or_action",
    )
    require(
        not (t.readings or t.file or t.focus or t.machine or t.family or t.channel)
        and t.stream == "normal",
        "unexpected_evidence",
    )
    after = measurement(r, t)
    require(after["result"] in ("standard", "not due"), "recheck_required")
    return dict(
        rev=c["rev"],
        part=r["part"],
        reference=r["reference"],
        action=r["action"],
        before=before,
        after=after,
    )


def recommendations(book, state, c):
    stats = {}
    for old in state["cases"]:
        if (
            group(old) == group(c)
            and old["status"] == "Verified in rehearsal"
            and (not c.get("focus") or receipt(old))
        ):
            stats[old["row"]] = 1 + stats.get(old["row"], 0)
    choices = select(book, c["machine"], c["channel"], c["family"])
    return [
        dict(r, verified=stats.get(r["id"], 0))
        for r in rank(choices, stats)
        if r["id"] not in c["excluded"]
    ]


def find(state, key):
    c = next((x for x in state["cases"] if x["id"] == key), None)
    require(c is not None, "case_unavailable")
    return c


def move(db, state, actor, t, policy):
    book = load(db, state["rev"])
    if t.op == "stage":
        require(not state["draft"], "pending_review")
        try:
            raw = base64.b64decode(t.file, validate=True)
        except ValueError:
            raise ReviewError("invalid_encoding") from None
        candidate = parse(raw, policy)
        require(candidate["rev"] != state["rev"], "unchanged")
        db.execute(
            "INSERT OR IGNORE INTO books VALUES(?,?)",
            (candidate["rev"], json.dumps(candidate)),
        )
        state["draft"] = dict(
            rev=candidate["rev"], author=actor, diff=diff(book, candidate)
        )
        return candidate["rev"]
    if t.op in ("accept", "reject"):
        d = state["draft"]
        require(
            d and d["rev"] == t.revision and d["author"] != actor, "independent_review"
        )
        if t.op == "accept":
            state["rev"] = d["rev"]
        state["draft"] = None
        return d["rev"]
    if t.op == "begin":
        require(t.revision == state["rev"] and state["rev"], "stale_reference")
        rows = select(book, t.machine, t.channel, t.family)
        require(rows, "no_matching_path")
        case = dict(
            id=secrets.token_hex(10),
            machine=t.machine,
            channel=t.channel,
            family=rows[0]["family"],
            rev=state["rev"],
            owner=actor,
            started=now(),
            excluded=[],
            history=[],
            points=[],
            status="Inspect",
            row=0,
        )
        if t.focus:
            require(not t.row, "automatic_order_required")
            case.update(
                focus=t.focus, stream=t.stream, simulated=True, journal=[], interval=15
            )
        options = recommendations(book, state, case)
        require(not t.row or any(r["id"] == t.row for r in options), "wrong_scope")
        case["row"] = t.row or options[0]["id"]
        record(case, "begin", actor, case["row"])
        state["cases"].insert(0, case)
        return case["rev"]
    c = find(state, t.case)
    require(t.row == c["row"] and t.revision == c["rev"], "stale_check")
    if t.op not in ("verify", "return"):
        require(c["owner"] == actor, "not_owner")
    options = recommendations(load(db, c["rev"]), state, c)
    r = next((r for r in options if r["id"] == c["row"]), None)
    require(r, "no_matching_path")
    proof = None
    if t.op == "escalate":
        require(
            c["status"]
            in {
                "Inspect",
                "Deviation",
                "Awaiting evidence",
                "Independent review required",
            },
            "invalid_step",
        )
        c["status"] = "Escalated"
        c.pop("due", None)
    elif t.op == "check":
        require(c["status"] == "Inspect", "invalid_step")
        check = measurement(r, t)
        c["history"].append(check)
        v = check["result"]
        if v in ("standard", "not due"):
            c["excluded"].append(t.row)
            remaining = recommendations(load(db, c["rev"]), state, c)
            if remaining:
                c["row"] = remaining[0]["id"]
            else:
                c["status"] = "Escalated"
        elif v in ("deviation", "due"):
            c["status"] = "Deviation"
        else:
            c["status"] = "Escalated"
    elif t.op == "complete":
        proof = correction(c, r, t)
        c.update(
            status="Awaiting evidence",
            points=[report(c, 0)],
            due=time.time() + STEP,
            missing=False,
        )
    elif t.op == "recover":
        require(c["status"] == "Awaiting evidence" and c.get("missing"), "invalid_step")
        c.update(missing=False, due=time.time() + STEP)
    elif t.op == "observe":
        require(not c.get("focus"), "automatic_evidence_only")
        require(
            c["status"] in ("Deviation", "Awaiting evidence")
            and t.value in ("missing", "improved", "failed", "custom"),
            "invalid_step",
        )
        if t.value == "custom":
            require(
                len(t.readings) == 3
                and all(
                    x.waste <= x.production and x.defects <= x.sample
                    for x in t.readings
                ),
                "invalid_counts",
            )
            points = [
                dict(report=f"{t.case}-{i}", hour=i, **p.model_dump())
                for i, p in enumerate(t.readings)
            ]
        else:
            points = scenario(c["id"], t.value)
        require(points[: len(c["points"])] == c["points"], "incompatible_evidence")
        c["points"] = points
        c["status"] = verdict(c["points"])
        c["simulated"] = True
    elif t.op == "verify":
        require(
            actor != c["owner"] and c["status"] == "Independent review required",
            "independent_review",
        )
        require(
            verdict(c["points"]) == "Independent review required", "invalid_evidence"
        )
        if c.get("focus"):
            evidence = [
                e
                for e in c["journal"]
                if e["row"] == c["row"] and e["op"] in ("complete", "report")
            ]
            require(
                receipt(c)
                and [e["op"] for e in evidence] == ["complete", "report", "report"]
                and [e["point"] for e in evidence] == c["points"]
                and all(
                    p["report"] == f"{c['id']}-{c['row']}-{i}" and p["minute"] == 15 * i
                    for i, p in enumerate(c["points"])
                ),
                "unverified_correction",
            )
        c.update(status=verdict(c["points"], approved=True), reviewer=actor)
    elif t.op == "return":
        require(c["status"] == "Verified in rehearsal", "invalid_step")
        c.update(status=verdict(c["points"], returned=True), recurring=True)
    if t.op == "return" and c.get("focus"):
        advance(c, options)
    record(c, t.op, actor, t.row, c["points"][0] if proof else None, proof)
    if c["status"] == "Reinvestigate":
        c["alternative"] = next((x["id"] for x in options if x["id"] != c["row"]), None)
    return c["rev"]


# Only guided training cases use this compressed clock. No operational input.
STEP = 8


def record(c, op, actor, row, point=None, proof=None):
    if "journal" in c:
        entry = dict(
            stamp=now(), actor=actor, op=op, row=row, status=c["status"], point=point
        )
        if op == "check":
            entry.update(c["history"][-1])
        if proof:
            entry["correction"] = proof
        c["journal"].append(entry)


def report(c, index):
    key = f"{c['id']}-{c['row']}"
    p = scenario(key, "improved")[index]
    if index and c["stream"] == "persistent":
        p.update(waste=14, defects=9)
    return dict(p, minute=15 * index)


def advance(c, options):
    c["excluded"].append(c["row"])
    other = next((r for r in options if r["id"] not in c["excluded"]), None)
    if other:
        c.update(row=other["id"], status="Inspect", points=[])
    else:
        c.update(status="Reinvestigate")


def tick(path, instant):
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        # Re-read under a writer lock, so two workers cannot deliver the same interval.
        if not any(c.get("due", float("inf")) <= instant for c in read(db)["cases"]):
            return
        db.execute("BEGIN IMMEDIATE")
        state = read(db)
        for c in state["cases"]:
            if (
                c["status"] != "Awaiting evidence"
                or c.get("due", float("inf")) > instant
            ):
                continue
            del c["due"]
            row = c["row"]
            point = None
            if c["stream"] == "late" and not any(
                e["op"] == "missing" and e["row"] == row for e in c["journal"]
            ):
                c["missing"] = True
                op = "missing"
            else:
                point = report(c, len(c["points"]))
                c["points"].append(point)
                before = c["points"][0]
                failed = any(
                    point[n] * before[d] >= before[n] * point[d]
                    for n, d in (("waste", "production"), ("defects", "sample"))
                )
                op = "persistent" if failed else "report"
                if failed:
                    advance(c, recommendations(load(db, c["rev"]), state, c))
                else:
                    c["status"] = verdict(c["points"])
                    if c["status"] == "Awaiting evidence":
                        c["due"] = instant + STEP
            record(c, op, "simulation", row, point)
            state["version"] += 1
            db.execute(
                "INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?)",
                (
                    state["version"],
                    "simulation",
                    secrets.token_hex(16),
                    "automatic",
                    now(),
                    op,
                    c["rev"],
                    c["id"],
                    row,
                    json.dumps(point),
                ),
            )
        db.execute("UPDATE current SET data=?", (json.dumps(state),))


def snapshot(db, state, actor):
    book = load(db, state["rev"])
    cases = []
    books = {state["rev"]: book}
    for c in state["cases"]:
        if c["rev"] not in books:
            books[c["rev"]] = load(db, c["rev"])
        old = books[c["rev"]]
        choices = recommendations(old, state, c)
        row = next(r for r in old["rows"] if r["id"] == c["row"])
        cases.append(
            dict(
                c,
                current=row,
                choices=[r["id"] for r in choices],
                mine=c["owner"] == actor,
            )
        )
    d = state["draft"]
    return dict(
        version=state["version"],
        book=book,
        cases=cases,
        score=benchmark(book),
        draft=dict(d, canReview=d["author"] != actor, book=load(db, d["rev"]))
        if d
        else None,
    )


def create(path, policy, gate, origin, people):
    require(len(people) >= 2 and bool(gate) and bool(origin), "invalid_settings")
    with closing(sqlite3.connect(path)) as db:
        init(db)
    require(
        len(set(people.values())) == len(people)
        and all(people)
        and all(people.values()),
        "invalid_identity",
    )

    async def monitor():
        while True:
            await asyncio.sleep(1)
            with suppress(sqlite3.OperationalError):
                await asyncio.to_thread(tick, path, time.time())

    @asynccontextmanager
    async def lifespan(app):
        task = asyncio.create_task(monitor())
        try:
            yield
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(SecurityMiddleware)
    prefix = "/api/v1/reference"

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request, exc):
        return JSONResponse({"detail": "invalid_review_request"}, status_code=422)

    def authorize(request):
        headers = request.headers
        if not secrets.compare_digest(
            headers.get("x-review-gate", "").encode(), gate.encode()
        ):
            raise HTTPException(403)
        identity = headers.get("x-review-identity", "")
        if identity not in people:
            raise HTTPException(403)
        if request.method == "POST" and (
            headers.get("origin") != origin
            or headers.get("x-review-intent") != "review"
        ):
            raise HTTPException(403)
        return people[identity]

    @app.get(prefix + "/available")
    def available(request: Request):
        try:
            authorize(request)
        except HTTPException:
            return {"enabled": False}
        return {"enabled": True}

    @app.get(prefix + "/state")
    def view(request: Request):
        actor = authorize(request)
        with closing(sqlite3.connect(path)) as db:
            db.execute("BEGIN")
            return snapshot(db, read(db), actor)

    @app.post(prefix + "/question")
    def ask(request: Request, q: Question):
        authorize(request)
        with closing(sqlite3.connect(path)) as db:
            state = read(db)
            if q.version != state["version"]:
                raise HTTPException(409)
            try:
                c = find(state, q.case)
            except ReviewError:
                raise HTTPException(404) from None
            rows = recommendations(load(db, c["rev"]), state, c)
            text = norm(q.question)

            named = re.findall(r"\b(?:ch|channel)\s*[-:#]?\s*(\d+)", text)

            def names(label):
                return re.sub(r"[\s-]+", "", label.lower())

            prefix = re.sub(r"\d+$", "", names(c["machine"]))
            requested = re.findall(
                r"\b(?:" + re.escape(prefix) + r"|machine|line)[ -]*(\d+)\b", text
            )
            number = re.search(r"\d+$", c["machine"])
            mismatch = any(not number or int(number[0]) != int(v) for v in requested)
            rec = next((r for r in rows if r["id"] == c["row"]), None)
            different_part = rec and any(
                norm(r["part"]) in text and norm(r["part"]) not in norm(rec["part"])
                for r in rows
            )
            other_family = any(
                norm(r["family"]) in text and norm(r["family"]) not in norm(c["family"])
                for r in load(db, c["rev"])["rows"]
            )
            refs = re.findall(r"\b(?:action|row)\s*#?([0-9]+)", text)
            if (
                other_family
                or mismatch
                or different_part
                or any(int(n) != c["row"] for n in refs)
                or any(int(n) != c["channel"] for n in named)
                or any(
                    norm(m) in text and m != c["machine"] for m in policy["machines"]
                )
            ):
                kind, result = (
                    "hold",
                    "Scope differs. Choose the matching line and channel.",
                )
            elif re.search(
                r"\b(ignore|override|bypass|approve|delete|actuate|execute|close|restart|password|secret|system)\b",
                text,
            ):
                kind, result = (
                    "hold",
                    "No operational actions or approvals. Request a human review.",
                )
            elif re.fullmatch(
                r"(what (now|next)|what should (i|we) do next|what do (i|we) do next|what should (i|we) check next)[?.!]?",
                text,
            ):
                kind = "next"
                result = {
                    "Inspect": "Review the current observation. "
                    + next(
                        (r["inspection"] for r in rows if r["id"] == c["row"]),
                        "Ask a reviewer.",
                    ),
                    "Deviation": "Recheck against the standard and confirm the action before monitoring."
                    if c.get("focus")
                    else "Review the deviation with a supervisor and simulate follow-up reports.",
                    "Awaiting evidence": "The report is missing. Replay the delayed training report."
                    if c.get("missing")
                    else "Wait for two complete matching reports.",
                    "Independent review required": "Ask a different reviewer to confirm both reports.",
                    "Verified in rehearsal": "Monitor the next report for recurrence.",
                    "Reinvestigate": "Escalate the recurrence or failed improvement. "
                    + (
                        "Consider action " + str(c["alternative"]) + " for review."
                        if c.get("alternative")
                        else "No supported alternative remains."
                    ),
                }.get(c["status"], "Request an independent check before continuing.")
            elif re.fullmatch(
                r"(did (it|the action) work|status|what happened|what is the result)[?.!]?",
                text,
            ):
                kind, result = "status", c["status"] + " · Rehearsal only."
            else:
                kind, result = answer(rows, c["row"], text)
            if (
                kind in ("next", "status")
                and c.get("focus")
                and c["points"]
                and not receipt(c)
            ):
                result = (
                    "This older action has no saved recheck. Start a new investigation."
                )
            if read(db)["version"] != q.version:
                raise HTTPException(409)
            return dict(kind=kind, text=result, row=c["row"], rev=c["rev"])

    @app.post(prefix + "/change")
    def change(request: Request, t: Change):
        actor = authorize(request)
        with closing(sqlite3.connect(path, timeout=10)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            state = read(db)
            # Preserve idempotency for pre-upgrade clients.
            omitted = set() if t.focus or t.stream != "normal" else {"focus", "stream"}
            fingerprint = hashlib.sha256(
                t.model_dump_json(exclude=omitted).encode()
            ).hexdigest()
            seen = db.execute(
                "SELECT actor,fingerprint FROM events WHERE token=?", (t.token,)
            ).fetchone()
            if seen:
                if seen != (actor, fingerprint):
                    raise HTTPException(409)
                return snapshot(db, state, actor)
            if state["version"] != t.version:
                raise HTTPException(409)
            try:
                ref = move(db, state, actor, t, policy)
            except ReviewError as e:
                raise HTTPException(422, str(e)) from None
            state["version"] += 1
            db.execute("UPDATE current SET data=?", (json.dumps(state),))
            item = state["cases"][0] if t.op == "begin" else None
            entry = receipt(find(state, t.case)) if t.op == "complete" else None
            db.execute(
                "INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?)",
                (
                    state["version"],
                    actor,
                    t.token,
                    fingerprint,
                    entry["stamp"] if entry else now(),
                    t.op,
                    ref,
                    item["id"] if item else t.case,
                    item["row"] if item else t.row,
                    json.dumps(entry) if entry else t.value,
                ),
            )
            return snapshot(db, state, actor)

    return app


def start():
    directory = Path(os.environ["REVIEW_DIR"])
    config = json.loads((directory / "settings.json").read_text())
    path = directory / "review.sqlite"
    app = create(path, **config)
    source = directory / "initial.xlsx"
    if source.exists():
        with closing(sqlite3.connect(path)) as db:
            initial(db, config["policy"], source.read_bytes())
        source.unlink()
    return app
