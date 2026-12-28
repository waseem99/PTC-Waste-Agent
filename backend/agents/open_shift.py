"""Seeded synthetic factory. Decisions can affect only later observations."""

from collections import Counter
from dataclasses import dataclass
from datetime import timedelta
from functools import lru_cache
from random import Random

from backend.agents import (
    command,
    conversation,
    decisions,
    inquiry,
    projection,
    studio,
    team,
)
from backend.agents.factory import BEGIN, POLICY, H
from backend.ingestion import training_portal as portal
from backend.ingestion.fleet import PROFILES
from backend.intelligence.common import RuleError

LINES = tuple(PROFILES)
TAGS = ("D-A", "D-B")


@dataclass(frozen=True)
class Incident:
    start: int
    end: int
    defect: int
    severity: int
    response: int


def schedule(seed):
    """Two overlapping faults plus independent arrivals and conflicting samples."""
    rnd = Random(seed)
    peak = rnd.randint(2, 5)
    delay = rnd.randint(2, 7)
    sources = rnd.sample(LINES, 2)
    faults = {}
    for eq in LINES:
        start = peak - rnd.randint(0, 1) if eq in sources else rnd.randint(1, 8)
        end = min(8, start + rnd.randint(2, 4))
        faults[eq] = Incident(
            start,
            end,
            rnd.randrange(2),
            rnd.randint(7, 14),
            rnd.choice([0, 40, 60, 80]),
        )
    if delay == peak:
        delay = peak + 1
    return faults, delay, rnd.choice(sources), peak


def choice(eq, defect):
    return str(1 + LINES.index(eq) + 4 * defect)


def sample(seed, hour, history, events):
    faults, _, contested, peak = events
    result = {}
    for i, eq in enumerate(LINES):
        rnd = Random(seed * 100 + hour * 10 + i)
        f = faults[eq]
        active = f.start <= hour <= f.end
        p = PROFILES[eq][0] + rnd.randint(-6, 6)
        if history and history[-1] in (choice(eq, 0), choice(eq, 1)):
            p -= 4
        extra = f.severity + rnd.randint(-1, 2) if active else 0
        if active and choice(eq, f.defect) in history[max(f.start - 1, hour - 3) :]:
            extra = round(extra * (100 - f.response) / 100)
        secondary = rnd.randint(1, 2)
        main = secondary + extra + rnd.randint(0, 1)
        tag = f.defect if active else rnd.randrange(2)
        # A shared sample-label error can fool both feeds. Keep the latent tag private.
        if active and Random(100000000 + seed * 100 + hour * 10 + i).randrange(20) == 0:
            tag = 1 - tag
        w = main + secondary
        quantities = [secondary, secondary]
        quantities[tag] = main
        conflict = (eq == contested and hour == peak) or rnd.randrange(12) == 0
        quality = [2, 2]
        quality[1 - tag if conflict else tag] = 2 * max(2, main // 2)
        result[eq] = dict(
            p=p,
            w=w,
            tags=dict(zip(TAGS, quantities)),
            quality=dict(zip(TAGS, quality)),
            stops=int(extra >= 9),
        )
    return result


def batch(seed, hour, history, values):
    start = BEGIN + (hour - 1) * H
    result = {"waste": [], "quality": [], "states": []}
    for eq, row in values.items():
        key = f"{seed}-{hour}-{eq}-{history}"
        common = dict(
            equipment=eq, start=start.isoformat(), end=(start + H).isoformat()
        )
        result["waste"].append(
            dict(
                **common, id=key, production=row["p"], waste=row["w"], tags=row["tags"]
            )
        )
        for q in range(4):
            tag = TAGS[q % 2]
            result["quality"].append(
                dict(
                    id=f"{key}-q{q}",
                    equipment=eq,
                    timestamp=(start + q * H / 4).isoformat(),
                    defect=tag,
                    quantity=row["quality"][tag] // 2,
                )
            )
        intervals = (
            ((0, 25, "RUN"), (25, 30, "FAIL"), (30, 60, "RUN"))
            if row["stops"]
            else ((0, 60, "RUN"),)
        )
        for j, (a, b, state) in enumerate(intervals):
            result["states"].append(
                dict(
                    id=f"{key}-s{j}",
                    equipment=eq,
                    state=state,
                    start=(start + timedelta(minutes=a)).isoformat(),
                    end=(start + timedelta(minutes=b)).isoformat(),
                )
            )
    return result


@lru_cache(maxsize=128)
def export(seed, hour, history, late):
    values = sample(seed, hour, history, schedule(seed))
    tables, receipts = portal.read(
        portal.FixturePortal(9 + hour, batch(seed, hour, history, values), late),
        9 + hour,
        late,
    )
    rows = {}
    for line in tables["waste"]:
        eq = line["equipment_code"]
        counts = Counter()
        for q in tables.get("quality", []):
            if q["equipment_code"] == eq:
                counts[q["defect_code"]] += q["quantity"]
        rows[eq] = dict(
            id=line["external_key"],
            source=receipts["waste"]["source"],
            p=line["production"],
            w=line["waste"],
            tags={x["defect_code"]: x["quantity"] for x in line["tags"]},
            quality=dict(counts) if counts else None,
            stops=sum(
                x["state"] == "FAIL" and x["equipment_code"] == eq
                for x in tables["states"]
            ),
        )
    return rows, receipts


@lru_cache(maxsize=4)
def library(eq):
    return studio.active([], eq)


def assess(history, sources, choices="", *, archive=True):
    lines, work, plans = {}, {}, {}
    for eq in LINES:
        edition, book = library(eq)
        line = team.from_window(
            [frame[eq] for frame in history],
            sources,
            BEGIN + len(history) * H,
            POLICY,
            edition,
            book,
        )
        treated = any(choice(eq, i) in choices for i in (0, 1))
        if line["decision"]["estimate"] and archive and not treated:
            line["decision"]["estimate"] = projection.predict(
                eq, [frame[eq] for frame in history]
            )
        line["decision"]["simulation"] = True
        if archive and not treated:
            for tag, trial in line["decision"]["comparison"].items():
                if tag in line["recent"]["matches"]:
                    trial["paired"] = projection.paired(
                        eq, len(history), tag, history[-1][eq]
                    )
        lines[eq] = line
        work[eq] = command.summarize(line, [])
        plans[eq] = inquiry.prepare(eq, "manager", line, work[eq], book, {})
        plans[eq]["followups"] = conversation.simulated(
            eq, history, choices, {choice(eq, i): tag for i, tag in enumerate(TAGS)}
        )
    leaders, reason = command.priority(lines, work, True)
    return dict(
        lines=lines,
        aligned=True,
        warning=4,
        critical=5,
        priority=decisions.priority(lines),
        command=dict(
            lines=work,
            inquiries=plans,
            leaders=leaders,
            reason=reason,
            queue=inquiry.queue(lines, work, True),
        ),
    )


def allowed(data):
    options = ["0"]
    for eq, plan in data["command"]["inquiries"].items():
        tags = data["lines"][eq]["recent"]["matches"]
        for i, tag in enumerate(TAGS):
            if tag in tags and any(r["tag"] == tag for r in plan["routes"]):
                options.append(choice(eq, i))
    return options


def totals(values):
    p = sum(r["p"] for r in values)
    w = sum(r["w"] for r in values)
    return dict(production=p, waste=w, rate=round(100 * w / p, 4))


def play(seed, choices):
    if (
        type(seed) is not int
        or not 1 <= seed <= 999999
        or not isinstance(choices, str)
        or len(choices) > 7
        or any(c not in "012345678" for c in choices)
    ):
        raise RuleError("invalid_shift")
    events = schedule(seed)
    delay = events[1]
    history, receipts, hours, baseline = [], [], [], []
    for hour in range(1, len(choices) + 2):
        prefix = choices[: hour - 1]
        if hour == delay + 1:
            history[-1], receipts[-1] = export(seed, delay, prefix[:-1], False)
        late = hour == delay
        rows, receipt = export(seed, hour, prefix, late)
        history.append(rows)
        receipts.append(receipt)
        base = sample(seed, hour, "", events)
        baseline.extend(base.values())
        # Resolve every choice against only the evidence available at its cutoff.
        action = choices[hour - 1] if hour <= len(choices) else None
        if action != "0":
            sources = [
                v["source"] for r in receipts for v in r.values() if "source" in v
            ]
            data = assess(history, sources, prefix)
            options = allowed(data)
            if action and action not in options:
                raise RuleError("unsupported_shift_choice")
        hours.append(
            dict(
                hour=hour,
                late=late,
                decision=action,
                observed=totals(list(rows.values())),
                baseline=totals(list(base.values())),
            )
        )
    return dict(
        seed=seed,
        choices=choices,
        hour=hour,
        team=data,
        hours=hours,
        allowed=options if hour < 8 else [],
        current=rows,
        receipts=receipts,
        observed=totals([r for frame in history for r in frame.values()]),
        baseline=totals(baseline),
    )
