"""Synthetic window rules. Never infer unique affected units from defect occurrences."""

from decimal import Decimal
import json
import os
from sqlalchemy import select
from backend.intelligence.common import (
    RuleError,
    digest,
    reflected,
    timestamp,
    encoded,
    uid,
    write_tx,
    window,
    rounded,
)
from backend.intelligence.cases import authorize, audit

STOP = "stop_count"
QUALITY = "quality_defect_percent"
METRICS = {STOP, QUALITY}


def limits(metric, warning, critical):
    from backend.intelligence.targets import threshold_value

    if metric not in METRICS:
        raise RuleError("invalid_metric_scope")
    w, c = threshold_value(warning), threshold_value(critical)
    if w >= c or (metric == STOP and (w != int(w) or c != int(c))):
        raise RuleError("invalid_bands")
    return w, c


def classify(metric, n, d, warning, critical):
    """Strictly above the boundary. Stop counts use one window, never percent."""
    w, c = limits(metric, warning, critical)
    if (
        type(n) is not int
        or type(d) is not int
        or n < 0
        or d <= 0
        or (metric == QUALITY and n > d)
        or (metric == STOP and d != 1)
    ):
        return dict(status="suppressed", severity=None, value=None)
    scaled = Decimal(n) * (100 if metric == QUALITY else 1)
    severity = "critical" if scaled > c * d else "warning" if scaled > w * d else None
    return dict(
        status="breach" if severity else "within_target",
        severity=severity,
        value=rounded(scaled / d),
    )


def specialist(metric):
    if metric == STOP:
        return dict(
            agent="Forge",
            hypothesis="Check whether a single interruption spans adjacent windows.",
            action="Compare the state transitions with the downtime log and confirm the stop code with maintenance.",
        )
    return dict(
        agent="Sentinel",
        hypothesis="Check whether category overlap or a changed sample size explains the rate.",
        action="Reconcile affected units with the inspection log and review the leading defect with Quality.",
    )


def training(conn):
    if (
        conn.dialect.name != "sqlite"
        or os.getenv("APP_MODE", "synthetic") != "synthetic"
    ):
        raise RuleError("synthetic_evidence_only")


def store(conn, eq, actor, kind, key, payload):
    training(conn)
    t = reflected(conn, "configuration_versions")["configuration_versions"]
    old = (
        conn.execute(
            select(t).where(
                t.c.equipment_id == eq, t.c.kind == kind, t.c.config_key == key
            )
        )
        .mappings()
        .first()
    )
    if old:
        if old["payload"] != encoded(payload):
            raise RuleError("evidence_conflict")
        return old["id"]
    now = timestamp()
    ident = uid()
    conn.execute(
        t.insert().values(
            id=ident,
            equipment_id=eq,
            kind=kind,
            config_key=key,
            version=1,
            status="published",
            payload=encoded(payload),
            actor=actor,
            created_at=now,
            published_at=now,
        )
    )
    return ident


def load(conn, eq, kind, key):
    t = reflected(conn, "configuration_versions")["configuration_versions"]
    r = conn.execute(
        select(t.c.payload).where(
            t.c.equipment_id == eq,
            t.c.kind == kind,
            t.c.config_key == key,
            t.c.status == "published",
        )
    ).scalar_one_or_none()
    return json.loads(r) if r else None


def review_sample(engine, principal, eq, start, end, inspected, affected):
    """Bind an explicitly reviewed distinct count to this exact interval and active sources."""
    from backend.intelligence.quality import quality_metrics_in_tx

    actor = authorize(principal, eq, {"manager"})
    a, b = window(start, end)
    if not (
        type(inspected) is int
        and type(affected) is int
        and 0 <= affected <= inspected <= 10**9
        and inspected
    ):
        raise RuleError("invalid_distinct_count")
    with write_tx(engine) as conn:
        training(conn)
        q = quality_metrics_in_tx(conn, eq, a, b)["quality"]
        counts = q["defect_quantities"]
        if not counts or not (max(counts.values()) <= affected <= sum(counts.values())):
            raise RuleError("inconsistent_sample")
        key = digest([a, b, q["source_ids"]])
        evidence = dict(
            start=a,
            end=b,
            sources=q["source_ids"],
            affected=affected,
            inspected=inspected,
        )
        if not load(conn, eq, "reviewed_sample", key):
            audit(
                conn,
                reflected(conn, "audit_events"),
                None,
                actor,
                "sample_reviewed",
                dict(machine=eq, **evidence),
            )
        return store(conn, eq, actor, "reviewed_sample", key, evidence)


def measurement(conn, target, a, b, clock, max_age):
    from backend.intelligence.quality import quality_metrics_in_tx

    training(conn)
    eq, metric = target["equipment_id"], target["metric"]
    config = load(conn, eq, "critical_limit", target["id"])
    facts = quality_metrics_in_tx(conn, eq, a, b)
    if metric == STOP:
        ids = facts["machine"]["source_ids"]
        n, d = facts["machine"]["failure_events"], 1
    else:
        ids = facts["quality"]["source_ids"]
        sample = (
            load(conn, eq, "reviewed_sample", digest([a, b, ids]))
            if facts["quality"]["observations"]
            else None
        )
        n, d = (sample["affected"], sample["inspected"]) if sample else (None, None)
    reason = (
        "window_not_ended"
        if b > clock
        else "stale_window"
        if clock - b > max_age
        else "missing_bands"
        if not config
        else "sample_unverified"
        if metric == QUALITY and not d
        else "state_coverage_unknown"
        if n is None
        else None
    )
    if reason:
        return ids, ("suppressed", reason, None, None, None, None)
    r = classify(metric, n, d, target["threshold"], config["critical"])
    return ids, (r["status"], "evaluated", r["severity"], r["value"], n, d)


def followup(conn, case, action, target, scope, baseline):
    """Bind two consecutive, already evaluated windows to the active sources."""
    ev = reflected(conn, "target_evaluations")["target_evaluations"]
    width = scope["ends_at"] - scope["starts_at"]
    first = action["effective_at"]
    if target["effective_to"] and first + 2 * width > target["effective_to"]:
        return []
    checks = []
    for i in range(2):
        a = first + i * width
        b = a + width
        row = (
            conn.execute(
                select(ev)
                .where(
                    ev.c.target_id == target["id"],
                    ev.c.starts_at == a,
                    ev.c.ends_at == b,
                )
                .order_by(ev.c.evaluated_at.desc(), ev.c.id.desc())
                .limit(1)
            )
            .mappings()
            .first()
        )
        if (
            not row
            or row["status"] not in ("breach", "within_target")
            or row["evaluated_at"] < b
        ):
            return []
        ids, actual = measurement(conn, target, a, b, b, width)
        if (
            not ids
            or ids != json.loads(row["source_ids"])
            or actual[0] != row["status"]
            or actual[4:] != (row["numerator"], row["denominator"])
        ):
            return []
        checks.append(row)
    passed = all(
        r["status"] == "within_target"
        and r["numerator"] * baseline["denominator"]
        < baseline["numerator"] * r["denominator"]
        for r in checks
    )
    ref = digest([case["id"], action["id"], baseline["id"], *[r["id"] for r in checks]])
    return [
        dict(
            report_id=ref,
            target_id=target["id"],
            starts_at=first,
            ends_at=first + 2 * width,
            numerator=checks[-1]["numerator"],
            denominator=checks[-1]["denominator"],
            value=checks[-1]["value"],
            threshold=target["threshold"],
            passed=passed,
            evaluations=[r["id"] for r in checks],
            metric=target["metric"],
        )
    ]
