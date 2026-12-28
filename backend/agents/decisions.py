"""Read-only training investigations. Predictions never authorize a case transition."""

from collections import Counter
from datetime import timedelta
from fractions import Fraction

from backend.agents import studio, supervisor


def rate(rows):
    return Fraction(100 * sum(r["w"] for r in rows), sum(r["p"] for r in rows))


def pace(rows, hours, saved=0):
    recent = rows[-3:]
    return Fraction(
        100
        * (
            3 * sum(r["w"] for r in rows)
            + hours * sum(r["w"] for r in recent)
            - 3 * saved
        ),
        3 * sum(r["p"] for r in rows) + hours * sum(r["p"] for r in recent),
    )


def number(value, digits=2):
    return float(round(value, digits))


def outlook(rows, end, remaining, warning, critical):
    """Compare exact ratios. Show discrete end-of-hour crossings only."""
    observed = rate(rows)
    available = len(rows) >= 3 and remaining > 0
    path = [observed]
    trials = []
    additional = None
    if available:
        path.extend(pace(rows, h) for h in range(1, remaining + 1))
        hourly = Fraction(sum(r["w"] for r in rows[-3:]), 3)
        additional = number(remaining * hourly)
        for delay in (0, 1):
            saved = (remaining - delay) * hourly / 5
            trials.append(
                dict(
                    delay=delay,
                    saved=number(saved),
                    rate=number(pace(rows, remaining, saved), 4),
                )
            )

    def crossing(limit):
        hours = next((h for h, value in enumerate(path) if value >= limit), None)
        return dict(
            hours=hours,
            at=supervisor.iso(end + timedelta(hours=hours))
            if hours is not None
            else None,
            limit=float(limit),
        )

    # Every validation origin uses only observations available before the held-out hour.
    recent_errors, flat_errors = [], []
    for i in range(3, len(rows)):
        actual = rate(rows[: i + 1])
        recent_errors.append(abs(pace(rows[:i], 1) - actual))
        flat_errors.append(abs(rate(rows[:i]) - actual))

    def average(errors):
        return number(sum(errors) / len(errors), 4) if errors else None

    return dict(
        available=available,
        additional=additional,
        scenarios=trials,
        warning=crossing(warning),
        critical=crossing(critical),
        samples=len(recent_errors),
        mae=average(recent_errors),
        flat_mae=average(flat_errors),
        caution=not recent_errors or sum(recent_errors) > sum(flat_errors),
    )


def leaders(counts):
    return sorted(k for k, v in counts.items() if v > 0 and v == max(counts.values()))


def reconcile(rows, book):
    """Rank by independent, same-hour corroboration. Never combine the two counts."""
    waste, quality = Counter(), Counter()
    votes = {}
    incomplete = []
    for field, counts in (("tags", waste), ("quality", quality)):
        if any(r[field] is None for r in rows):
            incomplete.append(field)
        else:
            for r in rows:
                counts.update(r[field])
    wl, ql = leaders(waste), leaders(quality)
    for tag in sorted(waste):
        ids = [
            r["id"]
            for r in rows
            if r["tags"].get(tag, 0) > 0 and (r["quality"] or {}).get(tag, 0) > 0
        ]
        if ids:
            votes[tag] = ids
    shared = set(wl) & set(ql) & set(votes)
    mappings = list((book or {}).get("mappings", {}).values())
    mapped = {m["tag"] for m in mappings if m["actions"]}
    hold = None
    if incomplete:
        hold = "incomplete"
    elif not wl or not ql:
        hold = "no_signal"
    elif not shared:
        hold = "disagreement"
    elif not (set(votes) | set(wl) | set(ql)) <= mapped:
        hold = "unmapped"
    candidates = []
    if not hold:
        for m in mappings:
            tag = m["tag"]
            if tag not in votes:
                continue
            # Only co-occurrence on the same report can activate a published pair rule.
            companions = {
                t for t in votes if t != tag and set(votes[t]) & set(votes[tag])
            }
            for rank in studio.rank(book, tag, m["channel"], companions, "", {}):
                a = book["actions"][rank["id"]]
                candidates.append(
                    dict(
                        tag=tag,
                        channel=m["channel"],
                        reports=votes[tag],
                        lead=tag in shared,
                        reasons=rank["reasons"],
                        component=a["component"],
                        hypothesis=a["hypothesis"],
                        inspection=a["inspection"],
                        action=rank["id"],
                    )
                )
        candidates.sort(
            key=lambda c: (c["lead"], len(c["reports"]), len(c["reasons"])),
            reverse=True,
        )
    return dict(
        waste_leaders=wl,
        quality_leaders=ql,
        missing=incomplete,
        hold=hold,
        candidates=candidates,
    )


HOLDS = {
    "incomplete": "Request complete tags and quarter-hour inspections before choosing a station.",
    "no_signal": "No positive leader in one or both feeds. Request a classified sample.",
    "disagreement": "The leading observations do not match in the same hour. Reconcile sample IDs and time windows with Quality.",
    "unmapped": "Request a reviewed mapping for the reported defects before inspection.",
}


def alternatives(candidates, rows, remaining):
    """Single-tag scenarios assume proportional waste reduction. Never sum overlapping tags."""
    actions = []
    seen = set()
    for candidate in candidates:
        tag = candidate["tag"]
        if tag in seen:
            continue
        seen.add(tag)
        counts = [r["tags"].get(tag) for r in rows[-3:]]
        if any(
            v is None or not 0 <= v <= r["w"] for v, r in zip(counts, rows[-3:])
        ) or not sum(counts):
            continue
        saved = Fraction(sum(counts) * remaining, 15)
        actions.append(
            dict(
                tag=tag,
                saved=number(saved),
                rate=number(pace(rows, remaining, saved), 4),
            )
        )
    return actions


def assess(rows, end, config, book):
    anchor, length, warn, critical = config
    elapsed = (end.hour - anchor) % length or length
    rows = rows[-elapsed:]
    if (
        end.minute
        or end.second
        or end.microsecond
        or len(rows) != elapsed
        or any(not r or r["p"] <= 0 or not 0 <= r["w"] <= r["p"] for r in rows)
        or len({r["id"] for r in rows}) != elapsed
    ):
        return None
    o = outlook(rows, end, length - elapsed, warn, critical)
    triggers = []
    before = rate(rows[-2:-1]) if len(rows) > 1 else None
    now = rate(rows[-1:])
    if before is not None and now > before:
        triggers.append("rise")
    for band in ("critical", "warning"):
        crossing = o[band]["hours"]
        if crossing is not None:
            triggers.append(band if not crossing else band + "_expected")
            break
    evidence = reconcile(rows, book)
    o["alternatives"] = (
        alternatives(evidence["candidates"], rows, length - elapsed)
        if o["available"]
        else []
    )
    hold = evidence["hold"]
    if hold:
        step = HOLDS[hold]
    else:
        top = evidence["candidates"][0]
        step = f"{top['component']} is the first candidate for {top['tag']}. Confirm the sample and channel before inspection."
    return dict(
        **evidence,
        triggers=triggers,
        outlook=o,
        step=step,
        previous_hour=number(before, 4) if before is not None else None,
        latest_hour=number(now, 4),
        reports=[r["id"] for r in rows],
    )


def priority(lines):
    """Rank actual critical, projected critical, warning, projected warning, then rise."""
    ranks = {
        "critical": 5,
        "critical_expected": 4,
        "warning": 3,
        "warning_expected": 2,
        "rise": 1,
    }
    active = {}
    for eq, line in lines.items():
        d = line["decision"]
        if not d["triggers"]:
            continue
        o = d["outlook"]
        eta = (
            o["critical"]["hours"]
            if o["critical"]["hours"] is not None
            else o["warning"]["hours"]
        )
        active[eq] = (
            max(ranks[t] for t in d["triggers"]),
            -(eta or 0),
            Fraction(line["waste"], line["production"]),
        )
    return [eq for eq, v in active.items() if v == max(active.values())]


def recovery(run, p):
    """After a failed check, only suggest review of an untried, pinned alternative."""
    if p["status"] in {
        "changed",
        "withdrawn",
        "restart",
        "refer",
        "escalated",
        "deviation",
    }:
        return None
    if p["status"] == "recurrence" or p["recurring"]:
        return "A linked recurrence needs a structured supervisor review before reusing an intervention."
    if (
        p.get("quality_check", {}).get("status") == "increased"
        or p["reason"] == "other_defect_increased"
    ):
        return "Ask Quality to reconcile competing defects and the sample references before another intervention."
    if p["status"] != "reassess":
        return None
    actions = (run.get("pinned") or {}).get("actions", {})
    for item in run["queue"][run["index"] + 1 :]:
        if item["id"] in actions:
            a = actions[item["id"]]
            return f"Request reassessment. If authorized, check {a['component']} next. {a['inspection']}"
    return "No remaining reviewed alternative. Refer to a supervisor for a new investigation."
