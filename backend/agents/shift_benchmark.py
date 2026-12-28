"""Independent checks and held-out shift-end scoring for generated observations."""

from collections import Counter
from fractions import Fraction
from functools import lru_cache
import json
from threading import Lock

from backend.agents import open_shift as sim

FIRST = 1
COUNT = 256
_lock = Lock()


def leaders(rows, field):
    totals = Counter()
    for row in rows:
        totals.update(row[field])
    peak = max(totals.values())
    return {tag for tag, n in totals.items() if n == peak and n > 0}


def expected(rows):
    """Reference policy from raw counts, independent of agent outputs and scores."""
    p = sum(row["p"] for row in rows)
    w = sum(row["w"] for row in rows)
    rate = Fraction(100 * w, p)
    state = "critical" if rate >= 5 else "warning" if rate >= 4 else "normal"
    missing = any(row["quality"] is None for row in rows)
    hold = missing or any(
        not (leaders(group, "tags") & leaders(group, "quality"))
        for group in (rows, rows[-1:])
    )
    critical = warning = None
    if len(rows) >= 3:
        avg_p = Fraction(sum(r["p"] for r in rows[-3:]), 3)
        avg_w = Fraction(sum(r["w"] for r in rows[-3:]), 3)
        for h in range(1, 9 - len(rows)):
            estimate = 100 * (w + h * avg_w) / (p + h * avg_p)
            if estimate >= 5 and critical is None:
                critical = h
            if estimate >= 4 and warning is None:
                warning = h
    if rate >= 5:
        priority = (6, 0, rate)
    elif critical:
        priority = (5, -critical, rate)
    elif hold:
        priority = (4, 0, 0)
    elif rate >= 4:
        priority = (3, 0, rate)
    elif warning:
        priority = (2, -warning, rate)
    elif (
        len(rows) > 1 and rows[-1]["w"] * rows[-2]["p"] > rows[-2]["w"] * rows[-1]["p"]
    ):
        priority = (1, 0, rate)
    else:
        priority = (0, 0, 0)
    return state, hold, priority


def normalized(seed, events):
    """Generate observations once. Never feed a future report to the agents."""
    for hour in range(1, 9):
        values = sim.sample(seed, hour, "", events)
        for eq, row in values.items():
            row.update(id=f"{seed}-{hour}-{eq}", source=f"export-{hour}")
        yield values


def run(first=FIRST, count=COUNT):
    if not (1 <= first <= 999999 and 1 <= count <= 1024 and first + count <= 1000000):
        raise ValueError("invalid benchmark range")
    checks = Counter()
    examples = []
    errors = []
    selected_errors = []
    selected_counts = Counter()
    methods = Counter()
    selected_misses = []
    flat = []
    predictions = Counter()

    def check(metric, ok, seed, hour, eq=None):
        checks[metric] += 1
        if not ok:
            checks[metric + "_errors"] += 1
            if len(examples) < 6:
                examples.append(dict(metric=metric, seed=seed, hour=hour, line=eq))

    misses = []
    for seed in range(first, first + count):
        events = sim.schedule(seed)
        raw = list(normalized(seed, events))
        final = {
            eq: 100 * sum(r[eq]["w"] for r in raw) / sum(r[eq]["p"] for r in raw)
            for eq in sim.LINES
        }
        for hour in range(1, 9):
            frames = raw[:hour]
            if events[1] == hour:
                frames[-1] = {
                    eq: dict(row, quality=None) for eq, row in frames[-1].items()
                }
            result = sim.assess(frames, [])
            ranks = {}
            for eq, line in result["lines"].items():
                rows = [frame[eq] for frame in frames]
                band, hold, ranks[eq] = expected(rows)
                plan = result["command"]["inquiries"][eq]
                check("classification", line["state"] == band, seed, hour, eq)
                check(
                    "evidence", bool(line["decision"]["hold"]) == hold, seed, hour, eq
                )
                if hold:
                    check(
                        "withheld",
                        not plan["routes"]
                        and not line["paths"]
                        and plan["mode"] == "hold",
                        seed,
                        hour,
                        eq,
                    )
                elif ranks[eq][0]:
                    check(
                        "investigation",
                        bool(plan["routes"]) and plan["mode"] in ("prevent", "inspect"),
                        seed,
                        hour,
                        eq,
                    )
                fault = events[0][eq]
                if fault.start <= hour <= fault.end:
                    predictions["active"] += 1
                    if plan["routes"]:
                        predictions["attempts"] += 1
                        if plan["routes"][0]["tag"] == sim.TAGS[fault.defect]:
                            predictions["matches"] += 1
                if 3 <= hour < 8:
                    estimate = line["forecast"]
                    errors.append(abs(estimate - final[eq]))
                    flat.append(abs(line["rate"] - final[eq]))
                    actual = final[eq] >= 5
                    selected = line["decision"]["estimate"]
                    value = selected["value"]
                    methods[selected["method"]] += 1
                    lower, upper = selected["interval"]
                    selected_counts["covered"] += int(lower <= final[eq] <= upper)
                    selected_errors.append(abs(value - final[eq]))
                    for key, signal in (
                        ("point", value >= 5),
                        ("review", selected["signal"] == "review"),
                    ):
                        if signal != actual:
                            selected_counts[
                                key + ("_missed" if actual else "_false")
                            ] += 1
                    if (
                        actual != (value >= 5)
                        and len(selected_misses) < 4
                        and not any(item["seed"] == seed for item in selected_misses)
                    ):
                        selected_misses.append(
                            dict(
                                seed=seed,
                                hour=hour,
                                line=eq,
                                forecast=value,
                                actual=round(final[eq], 4),
                            )
                        )
                    # The observation can have already crossed and then recovered.
                    predicted = estimate >= 5
                    predictions[
                        ("true_" if actual == predicted else "false_")
                        + ("positive" if predicted else "negative")
                    ] += 1
                    if (
                        actual != predicted
                        and len(misses) < 4
                        and not any(item["seed"] == seed for item in misses)
                    ):
                        misses.append(
                            dict(
                                seed=seed,
                                hour=hour,
                                line=eq,
                                forecast=estimate,
                                actual=round(final[eq], 4),
                            )
                        )
            best = max(ranks.values())
            required = {eq for eq, r in ranks.items() if r == best and r[0]}
            check("priority", set(result["command"]["leaders"]) == required, seed, hour)
    metrics = {
        key: dict(total=checks[key], errors=checks[key + "_errors"])
        for key in (
            "classification",
            "evidence",
            "withheld",
            "investigation",
            "priority",
        )
    }
    return dict(
        first=first,
        count=count,
        metrics=metrics,
        failures=examples,
        selected=dict(
            n=len(selected_errors),
            mae=round(sum(selected_errors) / len(selected_errors), 4),
            methods=dict(methods),
            misses=selected_misses,
            **{
                k: selected_counts[k]
                for k in (
                    "covered",
                    "point_missed",
                    "point_false",
                    "review_missed",
                    "review_false",
                )
            },
        ),
        forecast=dict(
            n=len(errors),
            mae=round(sum(errors) / len(errors), 4),
            flat=round(sum(flat) / len(flat), 4),
            misses=misses,
            **{
                k: predictions[k]
                for k in (
                    "true_positive",
                    "true_negative",
                    "false_positive",
                    "false_negative",
                )
            },
        ),
        diagnosis={k: predictions[k] for k in ("active", "attempts", "matches")},
    )


@lru_cache(maxsize=1)
def _fixed():
    return run()


def fixed():
    with _lock:
        return _fixed()


if __name__ == "__main__":
    result = fixed()
    print(json.dumps(result, indent=2))
    if result["failures"]:
        raise SystemExit(1)
