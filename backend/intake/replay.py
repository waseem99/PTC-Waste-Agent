"""Reconcile each measurement grain before asking for independent review."""

from functools import lru_cache
from datetime import timedelta
import sqlite3
from statistics import mean
from contextlib import closing
from backend.ingestion.stop_windows import stop_windows, summarize
from backend.ingestion.fleet import PROFILES
from backend.reference.catalog import verdict
from .fixtures import START, END, SCENARIOS, export, jobs, source
from .ledger import init, ingest, read, instant, mapping, require, MINUTE


def rate(n, d):
    return round(100 * n / d, 4) if d else None


def predict(rows, origin):
    """Seven same-hour observations per estimate, last seven as rolling holdouts."""
    history = sorted(rows, key=lambda x: x["start"])
    if len(history) < 14:
        return None
    for i, r in enumerate(history):
        a = origin - timedelta(days=len(history) - i)
        if (
            instant(r["start"]) != a
            or instant(r["end"]) != a + 60 * MINUTE
            or not r["production"]
        ):
            return None

    def estimate(offset):
        period = history[offset - 7 : offset]
        return rate(
            sum(x["waste"] for x in period), sum(x["production"] for x in period)
        )

    errors = [
        abs(estimate(i) - rate(history[i]["waste"], history[i]["production"]))
        for i in range(len(history) - 7, len(history))
    ]
    return dict(
        days=len(history),
        estimate=estimate(len(history)),
        error=round(mean(errors), 3),
        holdouts=len(errors),
        start=origin,
    )


def metric(rows, feed):
    if not rows:
        return None

    def total(key):
        return sum(r[key] for r in rows)

    if feed == "quality":
        a, b = total("a"), total("b")
        n = total("sample")
        return dict(
            a=a,
            b=b,
            defects=a + b,
            sample=n,
            rate=rate(a + b, n),
            a_rate=rate(a, n),
            b_rate=rate(b, n),
        )
    n, w = total("production"), total("waste")
    return dict(production=n, waste=w, rate=rate(w, n))


def analyse(machine, batches):
    def collect(feed, a=START, b=END):
        parts = [
            v
            for j, v in batches
            if j.feed == feed and (feed == "history" or a <= j.start < j.end <= b)
        ]
        if not parts or not all(parts):
            return []
        rows = sorted([r for v in parts for r in v[machine]], key=lambda r: r["start"])
        if feed != "history":
            cursor = a
            for row in rows:
                if instant(row["start"]) != cursor:
                    return []
                cursor = instant(row["end"])
            if cursor != b:
                return []
        return rows

    spans = [
        (instant(r["start"]), instant(r["end"]), r["state"])
        for j, v in batches
        if j.feed == "states" and v
        for r in v[machine]
    ]
    stops = stop_windows(sorted(spans), START, END)
    hours = []
    points = []
    for h in range(3):
        a = START + 60 * h * MINUTE
        b = a + 60 * MINUTE
        waste = metric(collect("waste", a, b), "waste")
        quality = metric(collect("quality", a, b), "quality")
        hours.append(
            dict(start=a, waste=waste, quality=quality, stop=stops["hours"][h])
        )
        if waste and quality:
            points.append(
                dict(
                    report=machine + "-" + a.isoformat(),
                    hour=h,
                    production=waste["production"],
                    waste=waste["waste"],
                    sample=quality["sample"],
                    defects=quality["defects"],
                )
            )
    quarters = []
    if any(j.feed == "waste" and j.end - j.start == 15 * MINUTE for j, _ in batches):
        for i in range(12):
            a = START + 15 * i * MINUTE
            b = a + 15 * MINUTE
            quarters.append(
                dict(
                    start=a,
                    waste=metric(collect("waste", a, b), "waste"),
                    quality=metric(collect("quality", a, b), "quality"),
                    stop=summarize(sorted(spans), a, b),
                )
            )
    outcome = (
        verdict(points)
        if stops["overall"]["coverage_complete"]
        else "Awaiting evidence"
    )
    q = metric(collect("quality"), "quality")
    w = metric(collect("waste"), "waste")
    prediction = (
        predict(collect("history"), END) if w and w["rate"] is not None else None
    )
    question = {
        "Awaiting evidence": "Restore the missing or invalid window before judging the action.",
        "Independent review required": "Both rates improved in both hours. A second reviewer must check the evidence.",
        "Reinvestigate": "At least one follow-up rate did not improve. Reopen the investigation and review alternatives.",
    }[outcome]
    initial, latest = hours[0]["waste"], hours[-1]["waste"]
    trend = "Check the baseline and final production counts."
    if (
        initial
        and latest
        and initial["rate"] is not None
        and latest["rate"] is not None
    ):
        delta = latest["rate"] - initial["rate"]
        trend = (
            f"Latest waste is {abs(delta):.2f} points {'above' if delta > 0 else 'below'} baseline."
            if delta
            else "Latest waste equals baseline."
        )
    crossing = any(x["left_unplanned"] for x in stops["hours"][1:])
    technical = "Check missing equipment states."
    if stops["overall"]["coverage_complete"]:
        technical = (
            "Review the stop spanning consecutive hours."
            if crossing
            else f"Review {stops['overall']['stops']} unplanned stops."
        )
    return dict(
        hours=hours,
        quarters=quarters,
        quality=q,
        waste=w,
        stops=stops,
        forecast=prediction,
        decision=outcome,
        reason=question,
        agents=[
            trend if w else "Hold waste conclusions until the feed is complete.",
            (
                "Review category "
                + ("A" if q["a"] > q["b"] else "B" if q["b"] > q["a"] else "A and B")
                + " first."
                if q and q["defects"]
                else "Check the quality sample before assigning a cause."
            ),
            technical,
        ],
    )


def report(db, plan):
    batches = [(j, read(db, j)) for j in plan]
    feeds = []
    for feed in ("waste", "quality", "states", "history"):
        scope = [(j, v) for j, v in batches if j.feed == feed]
        gaps = [j.start for j, v in scope if not v]
        feeds.append(
            dict(
                name=feed,
                expected=len(scope),
                received=len(scope) - len(gaps),
                missing=gaps,
                latest=max((j.end for j, v in scope if v), default=None),
            )
        )
    alerts = [
        dict(job=j.key, reason="Missing or withheld", start=j.start)
        for j, v in batches
        if not v
    ]
    return dict(
        mode="synthetic",
        live=False,
        start=START,
        end=END,
        feeds=feeds,
        alerts=alerts,
        lines={m: analyse(m, batches) for m in PROFILES},
        audit=[
            dict(job=k, attempt=n, status=s)
            for k, n, s in db.execute(
                "SELECT job,attempt,outcome FROM trace ORDER BY seq"
            )
        ],
    )


@lru_cache(maxsize=12)
def rehearsal(scenario, minutes=60):
    require(minutes in (15, 60), "unsupported_interval")
    require(scenario in SCENARIOS, "scenario")
    plan = jobs(scenario == "sparse", minutes)
    payloads = {j.key: export(j, scenario == "persistent") for j in plan}
    late = next(j for j in plan if j.feed == "quality" and j.end == END)
    if scenario in ("missing", "recovered"):
        payloads.pop(late.key)
    if scenario == "invalid":
        payloads[late.key] = b"not a workbook"
    client, fetch = source(payloads)
    with client, closing(sqlite3.connect(":memory:")) as db:
        init(db)

        def run(j):
            return ingest(db, j, fetch, mapping(), lambda delay: None)

        for j in plan:
            run(j)
        if scenario == "recovered":
            payloads[late.key] = export(late)
            # Rebuild the explicit manifest after a file arrives.
            fresh, retry = source(payloads)
            with fresh:
                ingest(db, late, retry, mapping(), lambda delay: None)
        run(plan[1])
        return report(db, plan)
