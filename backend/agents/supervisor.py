"""Evidence selection for an eight-hour synthetic review and isolated replay."""

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from backend.agents import shift_model, studio
from backend.ingestion.fleet import PROFILES
from backend.intelligence.cases import authorize
from backend.intelligence.common import RuleError, begin_read, digest, reflected, utc
from backend.intelligence.kpis import summarize
from backend.intelligence.quality import quality_metrics_in_tx

H = timedelta(hours=1)


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equipment_id: str = Field(min_length=1, max_length=64)
    end: datetime
    role: Literal["manager", "operator", "reviewer"]
    tick: int | None = Field(default=None, ge=0, le=96)
    story: Literal["rise", "gap", "recover", "repeat"] = "rise"
    model: bool = False
    hints: tuple[
        Literal[
            "paused",
            "losses",
            "repeat",
            "inspection",
            "trend",
            "missing",
            "quality",
            "downtime",
            "next",
        ],
        ...,
    ] = Field(default=(), max_length=6)
    focus: Literal["auto", "history", "quality", "stops", "tags", "trend"] = "auto"


def iso(t):
    return t.replace(tzinfo=timezone.utc).isoformat()


def block(rows):
    if len(rows) != 8 or any(r is None for r in rows):
        return None
    if len({r["id"] for r in rows}) != 8 or any(
        not r["source"] or not r["id"] or not 0 <= r["w"] <= r["p"] or not r["p"]
        for r in rows
    ):
        return None
    p = sum(r["p"] for r in rows)
    w = sum(r["w"] for r in rows)
    return dict(production=p, waste=w, rate=round(w * 100 / p, 4))


def evidence(conn, eq, end):
    start = end - 16 * H
    facts = summarize(conn, eq, start, end)
    quality = quality_metrics_in_tx(conn, eq, start, end, quarter_hours=True)
    states = quality["machine"]["stop_windows"]
    slots = quality["quality"]["intervals"]
    by_hour = {r["starts_at"]: r for r in facts["raw_reports"]}
    rows = []
    for i in range(16):
        at = start + i * H
        row = by_hour.get(at)
        if (
            not row
            or row["ends_at"] != at + H
            or "latest_source_rejected" in facts["warnings"]
            or any(
                r is not row and r["starts_at"] < at + H and r["ends_at"] > at
                for r in facts["raw_reports"]
            )
        ):
            rows.append(None)
            continue
        observations = [s["defects"] for s in slots[i * 4 : i * 4 + 4]]
        vi = None
        if len(observations) == 4 and all(x is not None for x in observations):
            vi = Counter()
            for x in observations:
                vi.update(x)
        rows.append(
            dict(
                id=row["id"],
                source=row["source_id"],
                p=row["production"],
                w=row["waste"],
                tags=row["tags"] if row["tags_available"] else None,
                quality=vi,
                stops=states["hours"][i]["stops"],
            )
        )
    # Count a stop crossing two clock hours only once for the shift.
    shift = quality_metrics_in_tx(conn, eq, end - 8 * H, end)
    return (
        rows,
        shift["machine"]["failure_events"],
        sorted(
            set(quality["quality"]["source_ids"] + quality["machine"]["source_ids"])
        ),
    )


def knowledge(book):
    if not book:
        return dict(duplicates=[], unmapped=[], conflicts=[], checks=0, available=False)
    groups = defaultdict(list)
    for k, a in book["actions"].items():
        groups[
            digest(
                [a.get(f) for f in ("component", "inspection", "hypothesis", "action")]
            )
        ].append(k)
    mapped = {m["tag"] for m in book["mappings"].values()}
    missing = set()
    conflicts = []
    for key, (zone, _) in book["pairs"].items():
        pair = set(key.split(" + "))
        missing.update(pair - mapped)
        for m in book["mappings"].values():
            if m["tag"] in pair and not any(
                book["actions"][a]["component"] == zone for a in m["actions"]
            ):
                conflicts.append(key + " / " + m["tag"] + " / " + m["channel"])
    return dict(
        available=True,
        duplicates=[sorted(x) for x in groups.values() if len(x) > 1],
        unmapped=sorted(missing),
        conflicts=sorted(conflicts),
        checks=studio.rehearse(book, book)["scenarios"],
    )


def handover(conn, eq, principal):
    t = reflected(conn, "configuration_versions", "cases", "case_context")
    v, c, x = (t[k] for k in ("configuration_versions", "cases", "case_context"))
    books = studio.versions(conn, v, eq, studio.BOOK)
    edition, book = studio.active(books, eq)
    runs = studio.latest_runs(conn, v, eq)
    cases = (
        conn.execute(
            select(
                c.c.id,
                c.c.status,
                c.c.owner,
                c.c.row_version,
                x.c.starts_at,
                x.c.recurrence_of,
            )
            .join(x, x.c.case_id == c.c.id)
            .where(c.c.equipment_id == eq)
            .order_by(c.c.created_at.desc(), c.c.id)
        )
        .mappings()
        .all()
    )
    pending = []
    for row in cases:
        if row["status"] == "closed":
            continue
        s = runs.get(row["id"])
        if (
            row["status"] == "investigating"
            and s
            and s["case_version"] != row["row_version"]
        ):
            s = None
        allowed = principal.role != "operator" or row["owner"] == principal.actor
        phase = s["phase"] if s and allowed else None
        if phase and not studio.active(books, eq, s["scope"]["edition"])[1]:
            phase = "withdrawn"
        pending.append(
            dict(
                case_id=row["id"] if allowed else None,
                status=row["status"],
                owner=row["owner"] if allowed else None,
                phase=phase,
                recurring=bool(row["recurrence_of"]),
                tag=s["scope"]["tag"] if phase else None,
                edition=s["scope"]["edition"] if phase else None,
                at=iso(row["starts_at"]) if row["starts_at"] else None,
                excluded=s["index"] if phase else None,
            )
        )
    scores = defaultdict(lambda: [0, 0])
    for cid, item in studio.impact(conn, eq, runs, books).items():
        s = runs[cid]["scope"]
        key = (item["action"], s["tag"], s["channel"], s["sku"], s["edition"])
        scores[key][0] += 1
        scores[key][1] += int(item["recurring"])
    return book, dict(
        edition=edition,
        open=len(pending),
        pending=pending[:20],
        recurrence=sum(bool(r["recurrence_of"]) for r in cases),
        scores=[
            dict(
                action=k[0],
                tag=k[1],
                channel=k[2],
                sku=k[3],
                edition=k[4],
                reviewed=n,
                recurring=r,
                retained=n - r,
                score=round(100 * (n - r) / n, 2) if n >= 3 else None,
            )
            for k, (n, r) in sorted(scores.items())
        ],
    )


def analyze(
    eq,
    end,
    rows,
    stops,
    sources,
    book,
    memory,
    simulated=False,
    focus="auto",
    model=False,
    hints=(),
):
    prev, cur = block(rows[:8]), block(rows[8:])
    last = rows[8:]
    tags = Counter()
    if cur and all(r["tags"] is not None for r in last):
        for r in last:
            tags.update(r["tags"])
    leaders = sorted(k for k, n in tags.items() if n and n == max(tags.values()))
    mapping = [
        m for m in (book or {}).get("mappings", {}).values() if m["tag"] in leaders
    ]
    paths = [
        dict(tag=m["tag"], channel=m["channel"], count=len(m["actions"]))
        for m in mapping
    ]
    unknown = sorted(
        set(tags) - {m["tag"] for m in (book or {}).get("mappings", {}).values()}
    )
    matched = bool(leaders) and not (set(leaders) & set(unknown))
    comparable = bool(prev and cur)
    quality_ok = bool(cur and all(r["quality"] is not None for r in last))
    state_ok = bool(
        cur and stops is not None and all(r["stops"] is not None for r in last)
    )
    high = (
        [r for r in last if r["w"] * prev["production"] > prev["waste"] * r["p"]]
        if comparable
        else []
    )
    overlap = sum(r["stops"] > 0 for r in high) if comparable and state_ok else None
    co_tags = (
        sum(
            any(r["quality"].get(k, 0) > 0 and r["tags"].get(k, 0) > 0 for k in leaders)
            for r in high
        )
        if comparable and quality_ok and leaders
        else None
    )
    rise = bool(
        comparable
        and cur["waste"] * prev["production"] > prev["waste"] * cur["production"]
    )
    gaps = [
        k
        for k, ok in [
            ("current", cur),
            ("previous", prev),
            ("quality", quality_ok),
            ("states", state_ok),
            ("tags", leaders or (cur and cur["waste"] == 0)),
            ("mapping", matched or not leaders),
        ]
        if not ok
    ]
    signals = dict(
        incomplete=bool(gaps),
        rising=rise,
        coincident=bool(overlap),
        quality_signal=bool(co_tags),
        recurring=bool(memory["recurrence"]),
    )
    order = []
    if gaps:
        order.append("coverage")
    if memory["open"] or signals["recurring"]:
        order.append("history")
    if overlap:
        order.append("stops")
    if co_tags:
        order.append("quality")
    if leaders:
        order.append("tags")
    if comparable:
        order.append("trend")
    if state_ok and not overlap:
        order.append("stops")
    if quality_ok and not co_tags:
        order.append("quality")
    permitted = order[:1] if gaps else order
    selected = (
        shift_model.choose(permitted, {**signals, "hints": hints})
        if model and focus == "auto"
        else None
    )
    if selected not in permitted:
        selected = None
    first = selected or (focus if focus in permitted else order[0])
    order = [first] + [k for k in order if k != first]
    check = dict(
        high=len(high) if comparable else None,
        overlap=overlap,
        co_tags=co_tags,
        stops=stops if state_ok else None,
        quality=sum(r is not None and r["quality"] is not None for r in last),
        leaders=leaders,
        tags=dict(tags),
        unknown=unknown,
        paths=paths,
    )
    hours = [
        dict(
            time=iso(end - (16 - i) * H),
            report=r["id"],
            source=r["source"],
            production=r["p"],
            waste=r["w"],
            stops=r["stops"],
            quality=r["quality"] is not None,
            observations=r["quality"],
            tags=r["tags"],
            above=r in high,
        )
        if r and 0 <= r["w"] <= r["p"] and r["p"]
        else None
        for i, r in enumerate(rows)
    ]
    return dict(
        equipment=eq,
        end=iso(end),
        simulated=simulated,
        hours=hours,
        sources=sources,
        previous=prev,
        current=cur,
        checks=check,
        gaps=gaps,
        signals=signals,
        order=order,
        baseline=permitted[0],
        memory=memory,
        library=knowledge(book),
        model_available=bool(shift_model.provider()),
        provider=shift_model.provider(),
        engine=("Azure OpenAI" if shift_model.provider() == "azure" else "local model")
        if selected
        else "rules fallback"
        if model
        else "rules",
    )


def replay(eq, tick, story, focus="auto", model=False):
    if eq not in PROFILES:
        raise RuleError("unknown_equipment")
    index = list(PROFILES).index(eq)
    rows = []
    for i in range(tick, tick + 16):
        if story == "gap" and i == 14:
            rows.append(None)
            continue
        peak = (
            i >= 12
            and (story != "recover" or i < 19)
            and (story != "repeat" or i % 6 < 3)
        )
        p = 200 + index * 20
        w = 5 + index + int(peak) * (2 + index * 2 + (i % 3))
        key = f"practice-{index}-{i}"
        rows.append(
            dict(
                id=key,
                source=key,
                p=p,
                w=w,
                tags={"D-A": w - 1, "D-B": 1},
                stops=int(peak and i % 2 == 0),
                quality={"D-A": int(peak)},
            )
        )
    return analyze(
        eq,
        datetime(2020, 2, 1) + (tick + 16) * H,
        rows,
        sum(r["stops"] for r in rows[8:] if r),
        ["synthetic-replay"],
        studio.scope_book(studio.template(), eq),
        dict(edition=0, open=0, pending=[], recurrence=0, scores=[]),
        True,
        focus,
        model,
    )


def plan(engine, principal, body, *, console=False):
    eq = body.equipment_id
    authorize(principal, eq, {"manager", "operator", "reviewer"})
    if body.tick is not None:
        return replay(
            eq,
            body.tick,
            body.story,
            body.focus,
            body.model and shift_model.provider() != "azure",
        )
    end = utc(body.end)
    if end.minute or end.second or end.microsecond:
        raise RuleError("whole_hour_required")
    if end < datetime(2000, 1, 2):
        raise RuleError("unsupported_window")
    with engine.connect() as conn:
        begin_read(conn)
        studio.known(conn, "equipment", eq)
        rows, stops, source_ids = evidence(conn, eq, end)
        book, memory = handover(conn, eq, principal)
        if console:
            from backend.agents import team

            brief = team.from_window(
                rows, source_ids, end, team.policy(), memory["edition"], book
            )
            quality = quality_metrics_in_tx(conn, eq, end - 8 * H, end)
            verified = {
                "line": {
                    k: brief.get(k)
                    for k in (
                        "start",
                        "end",
                        "finish",
                        "production",
                        "waste",
                        "rate",
                        "state",
                        "exchange",
                    )
                },
                "estimate": (brief.get("decision", {}).get("estimate") or {}).get("value"),
                "mtbf": quality["machine"]["mtbf_hours"],
                "failures": quality["machine"]["failure_events"],
            }
    result = analyze(
        eq,
        end,
        rows,
        stops,
        source_ids,
        book,
        memory,
        False,
        body.focus,
        body.model,
        body.hints,
    )
    if console:
        result.update(console=verified, provider=None, model_available=False)
    result["snapshot"] = digest(
        [
            principal.role,
            principal.actor,
            result.get("console"),
            eq,
            result["end"],
            result["hours"],
            source_ids,
            result["checks"],
            result["gaps"],
            memory,
            result["library"],
        ]
    )
    return result
