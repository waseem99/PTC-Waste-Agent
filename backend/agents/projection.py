"""Shift-end forecasts. Only untreated Open shift lines use the synthetic archive."""

from collections import defaultdict
from functools import lru_cache
from math import ceil
from statistics import fmean
from threading import Lock

from backend.agents import decisions

METHODS = ("flat", "pace", "peers")
LOCK = Lock()


def local(rows, outlook, pace_value):
    """Select on earlier one-step errors. These do not calibrate a shift-end interval."""
    if not outlook["available"]:
        return None
    pace = outlook["mae"]
    flat = outlook["flat_mae"]
    use_flat = pace is not None and flat < pace
    return dict(
        method="flat" if use_flat else "pace",
        value=decisions.number(decisions.rate(rows), 4) if use_flat else pace_value,
        samples=outlook["samples"],
        errors=dict(pace=pace, flat=flat),
        interval=None,
        calibration=0,
        peers=None,
        basis="within_shift",
    )


def pattern(rows):
    # A fixed bin in generated waste units, never a plant alarm threshold.
    return tuple(row["w"] >= 7 for row in rows)


def totals(rows):
    return sum(r["p"] for r in rows), sum(r["w"] for r in rows)


def candidates(rows, groups):
    n = len(rows)
    p, w = totals(rows)
    rp, rw = totals(rows[-3:])
    h = 8 - n
    means = groups.get(pattern(rows))
    values = dict(flat=100 * w / p, pace=100 * (3 * w + h * rw) / (3 * p + h * rp))
    if means:
        count, future_p, future_w = means
        values["peers"] = 100 * (count * w + future_w) / (count * p + future_p)
    return values


def archive(start, count):
    from backend.agents import open_shift as sim

    for seed in range(start, start + count):
        events = sim.schedule(seed)
        shift = [sim.sample(seed, h, "", events) for h in range(1, 9)]
        for eq in sim.LINES:
            yield eq, [frame[eq] for frame in shift]


@lru_cache(maxsize=1)
def reference():
    # Disjoint, non-selectable seeds for fitting, method selection and calibration.
    groups = defaultdict(dict)
    for eq, rows in archive(1_100_001, 512):
        for n in range(3, 8):
            p, w = totals(rows[n:])
            tally = groups[eq, n].setdefault(pattern(rows[:n]), [0, 0, 0])
            tally[0] += 1
            tally[1] += p
            tally[2] += w
    scores = defaultdict(lambda: defaultdict(list))
    for eq, rows in archive(1_200_001, 160):
        p, w = totals(rows)
        for n in range(3, 8):
            values = candidates(rows[:n], groups[eq, n])
            for method in METHODS:
                # Use the same sparse-pattern fallback in validation and at inference.
                scores[eq, n][method].append(
                    abs(values.get(method, values["flat"]) - 100 * w / p)
                )
    rules = {}
    for key, samples in scores.items():
        errors = {method: fmean(values) for method, values in samples.items()}
        winner = min(METHODS, key=errors.get)
        rules[key] = (winner, {m: round(v, 4) for m, v in errors.items()})
    residuals = defaultdict(list)
    for eq, rows in archive(1_300_001, 160):
        p, w = totals(rows)
        for n in range(3, 8):
            values = candidates(rows[:n], groups[eq, n])
            winner = rules[eq, n][0]
            residuals[eq, n].append(
                abs(values.get(winner, values["flat"]) - 100 * w / p)
            )
    radii = {
        key: sorted(values)[ceil(0.9 * (len(values) + 1)) - 1]
        for key, values in residuals.items()
    }
    return groups, rules, radii


def predict(eq, rows, critical=5):
    key = (eq, len(rows))
    with LOCK:
        groups, rules, radii = reference()
    values = candidates(rows, groups[key])
    winner, errors = rules[key]
    method = winner if winner in values else "flat"
    point = values[method]
    radius = radii[key]
    # Separate a raw crossing from a more conservative advisory. A watch is
    # still visible, and neither estimate can downgrade an actual breach.
    point = round(point, 4)
    guard = round(max(0, point - radius / 2), 4)
    return dict(
        method=method,
        value=point,
        guard=guard,
        signal="review"
        if guard >= critical
        else "watch"
        if point >= critical
        else "below",
        samples=160,
        errors=errors.copy(),
        interval=[round(max(0, point - radius), 4), round(min(100, point + radius), 4)],
        calibration=160,
        peers=groups[key].get(pattern(rows), [0])[0],
        basis="simulation",
    )


@lru_cache(maxsize=1)
def paired_archive():
    """Synthetic lab only. Paired one-hour responses on independent training shifts."""
    from backend.agents import open_shift as sim

    pairs = defaultdict(list)
    for seed in range(1_400_001, 1_400_513):
        events = sim.schedule(seed)
        frames = [sim.sample(seed, h, "", events) for h in range(1, 9)]
        for h in range(1, 8):
            if h == events[1]:
                continue
            for eq, row in frames[h - 1].items():
                tags = set(decisions.leaders(row["tags"])) & set(
                    decisions.leaders(row["quality"])
                )
                for tag in tags:
                    branch = "0" * (h - 1) + sim.choice(eq, sim.TAGS.index(tag))
                    changed = sim.sample(seed, h + 1, branch, events)[eq]
                    pairs[eq, h, tag, row["w"] >= 7].append(
                        frames[h][eq]["w"] - changed["w"]
                    )
    return {
        key: dict(
            trials=len(values),
            improved=sum(v > 0 for v in values),
            saved=round(fmean(values), 2),
        )
        for key, values in pairs.items()
        if len(values) >= 12
    }


def paired(eq, hour, tag, row):
    with LOCK:
        item = paired_archive().get((eq, hour, tag, row["w"] >= 7))
    return item.copy() if item else None
