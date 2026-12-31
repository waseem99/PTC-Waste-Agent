"""Three scoped training specialists. No external inference or writes."""

from collections import Counter
from datetime import timedelta
import os
from decimal import Decimal, InvalidOperation
from sqlalchemy import func
from backend.agents import decisions, inquiry, projection, review, studio, supervisor
from backend.ingestion.fleet import PROFILES
from backend.ingestion.runtime import active_facts
from backend.intelligence.common import RuleError, begin_read, reflected
from backend.intelligence.cases import authorize, Principal

H = timedelta(hours=1)
iso = supervisor.iso


def policy():
    try:
        anchor = int(os.getenv("DEMO_SHIFT_START_UTC", "2"))
        length = int(os.getenv("DEMO_SHIFT_LENGTH", "8"))
        warn = Decimal(os.getenv("DEMO_WARNING_PERCENT", "4"))
        critical = Decimal(os.getenv("DEMO_CRITICAL_PERCENT", "5"))
        if not (
            0 <= anchor < 24
            and length in {6, 8, 12}
            and 0 < warn < critical <= 100
            and warn >= Decimal("0.001")
        ):
            raise ValueError
        return anchor, length, warn, critical
    except (ValueError, InvalidOperation):
        raise RuleError("invalid_training_shift_policy") from None


def project(rows, remaining):
    """Volume-weighted cumulative projection at the actual configured cutoff."""
    if not rows or any(not r or not r["p"] or not 0 <= r["w"] <= r["p"] for r in rows):
        return None
    production = waste = 0
    observed = []
    for row in rows:
        production += row["p"]
        waste += row["w"]
        observed.append(round(100 * waste / production, 4))
    projected = []
    if len(rows) >= 3:
        p = sum(r["p"] for r in rows[-3:])
        w = sum(r["w"] for r in rows[-3:])
        for h in range(1, remaining + 1):
            projected.append(
                round(100 * (3 * waste + h * w) / (3 * production + h * p), 4)
            )
    return dict(
        production=production,
        waste=waste,
        rate=observed[-1],
        observed=observed,
        projected=projected,
        forecast=projected[-1] if projected else None,
    )


def quality_agent(rows):
    """Count inspection quantities separately. Link only positive same-hour observations."""
    if any(not r or r["quality"] is None for r in rows):
        return dict(
            counts=None,
            matches=[],
            message="Inspections incomplete. Request the missing quarter-hour observations.",
        )
    counts = Counter()
    matches = []
    for r in rows:
        counts.update(r["quality"])
        for k, n in r["quality"].items():
            if n > 0 and (r["tags"] or {}).get(k, 0) > 0:
                matches.append(
                    dict(
                        tag=k,
                        report=r["id"],
                        stop=None if r["stops"] is None else r["stops"] > 0,
                    )
                )
    tags = sorted({m["tag"] for m in matches})
    return dict(
        counts=dict(sorted(counts.items())),
        matches=matches,
        message=(
            f"{', '.join(tags)} also appear in inspections during the same hours. Check the physical sample."
            if tags
            else "No confirmed same-hour match. Check the sample and tag coverage."
        ),
    )


def technical_agent(quality, book, candidates=()):
    matched = {m["tag"] for m in quality["matches"]}
    mapped = {m["tag"] for m in (book or {}).get("mappings", {}).values()}
    if not matched or not matched <= mapped:
        return (
            [],
            "Hold guidance until inspection evidence and published mappings agree.",
        )
    paths = []
    seen = set()
    for item in candidates:
        key = (item["tag"], item["channel"])
        if item["tag"] in matched and key not in seen:
            seen.add(key)
            paths.append({k: item[k] for k in ("tag", "channel", "component")})
    return (
        paths,
        "Confirm the channel and measured case before choosing a station. Cause unconfirmed.",
    )


def brief(conn, eq, end, config, tab):
    empty = dict(
        state="unknown", rate=None, forecast=None, end=iso(end) if end else None
    )
    if not end or end.minute or end.second or end.microsecond:
        return empty
    rows, _, sources = supervisor.evidence(conn, eq, end)
    edition, book = studio.active(studio.versions(conn, tab, eq, studio.BOOK), eq)
    return from_window(rows, sources, end, config, edition, book)


def from_window(rows, sources, end, config, edition, book):
    """Shared decision path for scoped reports and isolated training exports."""
    empty = dict(state="unknown", rate=None, forecast=None, end=iso(end))
    anchor, length, warn, critical = config
    elapsed = (end.hour - anchor) % length or length
    remaining = length - elapsed
    rows = rows[-elapsed:]
    current = project(rows, remaining)
    if (
        not current
        or len({r["id"] for r in rows}) != elapsed
        or any(not r["source"] for r in rows)
    ):
        return empty
    actual = Decimal(current["waste"] * 100) / current["production"]
    state = (
        "critical" if actual >= critical else "warning" if actual >= warn else "normal"
    )
    finish = end + remaining * H
    waste = f"Shift waste is {current['rate']:.2f}%."
    if current["forecast"] is not None:
        waste += f" At the recent pace, expect {current['forecast']:.2f}% by {finish:%H:%M} UTC."
    else:
        waste += (
            " Shift complete."
            if remaining == 0
            else " Need three complete hours to project."
        )
    quality = quality_agent(rows)
    decision = decisions.assess(rows, end, config, book)
    if not decision:
        return empty
    estimate = projection.local(rows, decision["outlook"], current["forecast"])
    decision["estimate"] = estimate
    decision["comparison"] = review.compare(rows, remaining)
    recent = inquiry.observe(rows)
    if recent["challenge"] and not decision["hold"]:
        decision.update(
            hold="disagreement",
            candidates=[],
            step="Latest leaders conflict. Reconcile sample IDs and the report hour with Quality.",
        )
        decision["outlook"]["alternatives"] = []
    if decision["hold"]:
        decision["comparison"] = {}
    paths, _ = technical_agent(quality, book, decision["candidates"])
    if "rise" in decision["triggers"]:
        waste += f" Hourly rate rose from {decision['previous_hour']:.2f}% to {decision['latest_hour']:.2f}%."
    technical = decision["step"]
    if recent["challenge"]:
        quality["message"] = (
            "Latest waste leaders · "
            + ", ".join(recent["latest_waste"])
            + ". Latest inspection leaders · "
            + ", ".join(recent["latest_quality"])
            + ". Reconcile the same hour with Quality."
        )
    elif decision["hold"] == "disagreement":
        quality["message"] = (
            "Waste leads on "
            + ", ".join(decision["waste_leaders"])
            + ". Inspections lead on "
            + ", ".join(decision["quality_leaders"])
            + ". Same-hour agreement is missing."
        )
    exchange = [
        dict(agent="Waste", to="Quality", text=waste),
        dict(agent="Quality", to="Technical", text=quality["message"]),
        dict(agent="Technical", to="Operator", text=technical),
    ]
    return dict(
        **current,
        recent=recent,
        decision=decision,
        state=state,
        start=iso(end - elapsed * H),
        end=iso(end),
        finish=iso(finish),
        remaining=remaining,
        quality=quality,
        paths=paths,
        exchange=exchange,
        edition=edition,
        sources=sources,
        reports=[
            dict(
                id=r["id"],
                source=r["source"],
                at=iso(end - (elapsed - i) * H),
                tags=sorted(k for k, n in (r["tags"] or {}).items() if n),
            )
            for i, r in enumerate(rows)
        ],
    )


def read(engine, role, *, config=None):
    cfg = config or policy()
    principal = Principal("demo-" + role, role, frozenset(PROFILES))
    with engine.connect() as conn:
        begin_read(conn)
        tables = reflected(
            conn, "waste_reports", "source_heads", "configuration_versions"
        )
        w = tables["waste_reports"]
        latest = dict(
            conn.execute(
                active_facts(tables, "waste")
                .with_only_columns(w.c.equipment_id, func.max(w.c.ends_at))
                .group_by(w.c.equipment_id)
            ).all()
        )
        lines = {}
        for eq in PROFILES:
            authorize(principal, eq, {"manager", "reviewer", "operator"})
            lines[eq] = brief(
                conn, eq, latest.get(eq), cfg, tables["configuration_versions"]
            )
        from backend.agents import command

        aligned = (
            all(v["rate"] is not None for v in lines.values())
            and len({v["end"] for v in lines.values()}) == 1
        )
        work = command.build(
            conn, principal, tables["configuration_versions"], lines, aligned
        )
    priority = decisions.priority(lines) if aligned else []
    return dict(
        lines=lines,
        command=work,
        aligned=aligned,
        priority=priority,
        warning=float(cfg[2]),
        critical=float(cfg[3]),
    )


def quality_outcomes(conn, eq, runs, pulse):
    """Compare inspection quantities per equal one-hour window, not a defect rate."""
    from datetime import datetime
    from backend.intelligence.quality import quality_metrics_in_tx
    from backend.intelligence.common import utc

    cache = {}
    for cid, p in pulse.items():
        if not p["points"]:
            continue
        run = runs[cid]
        values = []
        sources = set()
        hourly = (
            datetime.fromisoformat(run["ends_at"])
            - datetime.fromisoformat(run["starts_at"])
            == H
        )
        for point in p["points"]:
            at = utc(datetime.fromisoformat(point["starts_at"]))
            if not hourly or at.minute or at.second or at.microsecond:
                break
            if at not in cache:
                cache[at] = quality_metrics_in_tx(
                    conn, eq, at, at + H, quarter_hours=True
                )["quality"]
            q = cache[at]
            sources.update(q["source_ids"])
            if any(slot["defects"] is None for slot in q["intervals"]):
                break
            value = (q["defect_quantities"] or {}).get(p["tag"])
            if value is None:
                break
            values.append(value)
        status = "pending"
        if len(values) == 3:
            status = (
                "increased"
                if max(values[1:]) > values[0]
                else "lower"
                if max(values[1:]) < values[0]
                else "not_sustained"
            )
        p["quality_check"] = dict(status=status, counts=values, sources=sorted(sources))
