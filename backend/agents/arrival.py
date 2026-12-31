"""Authenticated, opt-in report arrival rehearsal. Never install a scheduler."""

import argparse
from datetime import datetime, timedelta, timezone
import json
import os
import sys
import time

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from backend.agents import studio, supervisor
from backend.db import build_engine
from backend.ingestion.fleet import PROFILES
from backend.ingestion.runtime import active_facts
from backend.intelligence import native_operational, targets, verification
from backend.intelligence.cases import authorize, audit
from backend.intelligence.common import RuleError, digest, reflected, utc, write_tx
from backend.intelligence.quality import quality_metrics_in_tx
from backend.microsoft.config import settings
from backend.microsoft.identity import IdentityError

KIND = "operator_arrival"
LOOKBACK = timedelta(days=1)


def enabled(engine):
    return (
        os.getenv("APP_MODE") == "synthetic"
        and os.getenv("AUTH_MODE") == "verified"
        and os.getenv("OPERATOR_REHEARSAL") == "1"
        and engine.dialect.name == "sqlite"
        and not os.getenv("PARTIAL_SCOPE_REVIEW_CONFIG")
    )


def record(conn, tables, eq, actor, key, value, now):
    v = tables["configuration_versions"]
    row = conn.execute(
        select(v.c.version, v.c.payload)
        .where(v.c.kind == KIND, v.c.equipment_id == eq, v.c.config_key == key)
        .order_by(v.c.version.desc())
        .limit(1)
    ).first()
    code = digest(value)
    if row and json.loads(row.payload)["fingerprint"] == code:
        return False
    version = row.version + 1 if row else 1
    data = dict(**value, fingerprint=code, at=supervisor.iso(now))
    entry = studio.store(conn, tables, eq, actor, KIND, key, version, "observed", data)
    audit(
        conn,
        tables,
        value.get("case"),
        actor,
        "arrival_assessed",
        dict(
            equipment=eq,
            entry=entry,
            version=version,
            fingerprint=code,
            state=value["state"],
        ),
    )
    return True


def follow(conn, tables, eq, actor, clock):
    cases, actions = tables["cases"], tables["corrective_actions"]
    changed = 0
    pending = select(cases).where(
        cases.c.equipment_id == eq, cases.c.status == "awaiting_verification"
    )
    for case in conn.execute(pending).mappings():
        action = (
            conn.execute(
                select(actions)
                .where(actions.c.case_id == case["id"])
                .order_by(actions.c.created_at.desc(), actions.c.id)
                .limit(1)
            )
            .mappings()
            .first()
        )
        if not action:
            continue
        evidence = verification.evidence_candidates(conn, case, action)
        first = evidence[0] if evidence and evidence[0]["ends_at"] <= clock else None
        state = (
            "hold"
            if not first
            else ("review" if first["passed"] else "failed_review_required")
        )
        changed += record(
            conn,
            tables,
            eq,
            actor,
            "case/" + case["id"],
            dict(
                case=case["id"],
                row_version=case["row_version"],
                action=action["id"],
                report=first["report_id"] if first else None,
                state=state,
            ),
            clock,
        )
    return changed


def poll(engine, verifier, authorization, eq, now):
    if (
        not enabled(engine)
        or os.getenv("OPERATOR_OBSERVER") != "1"
        or eq not in PROFILES
    ):
        raise RuleError("observer_disabled")
    p = verifier.authenticate(authorization)
    actor = authorize(p, eq, {"manager"})
    if native_operational.bounds(engine, {eq}):
        raise RuleError("native_evidence_required")
    clock = utc(now)
    changed = breaches = held = 0
    with write_tx(engine) as conn:
        t = reflected(
            conn,
            "target_versions",
            "waste_reports",
            "source_heads",
            "configuration_versions",
            "audit_events",
            "cases",
            "corrective_actions",
        )
        version = t["target_versions"]
        metrics = dict(conn.execute(select(version.c.id,version.c.metric).where(version.c.equipment_id==eq)).all())
        w = t["waste_reports"]
        closed = (
            active_facts(t, "waste")
            .where(
                w.c.equipment_id == eq,
                w.c.ends_at <= clock,
                w.c.ends_at > clock - LOOKBACK,
            )
            .order_by(w.c.starts_at, w.c.id)
        )
        rows = conn.execute(closed.limit(257)).mappings().all()
        if len(rows) > 256:
            raise RuleError("batch_limit")
        for row in rows:
            a, b = row["starts_at"], row["ends_at"]
            if not timedelta(0) < b - a <= LOOKBACK:
                raise RuleError("invalid_report_window")
            checks = targets.evaluate_locked(conn, actor, eq, a, b, clock, LOOKBACK)
            facts = quality_metrics_in_tx(conn, eq, a, b)
            machine, quality = facts["machine"], facts["quality"]
            held_metrics = {metrics[e["target_id"]] for e in checks if e["status"] == "suppressed"}
            gaps = [
                k
                for k, ok in (
                    ("target", bool(checks)),
                    ("waste", not held_metrics.intersection({"waste_percent", "defect_tag_percent"})),
                    ("states", machine["coverage_complete"] and "stop_count" not in held_metrics),
                    (
                        "quality",
                        "quality_defect_percent" not in held_metrics and quality["observations"] is not None
                        and quality["compliance_percent"] is not None,
                    ),
                )
                if not ok
            ]
            ids = sorted(e["id"] for e in checks)
            hit = sum(e["status"] == "breach" for e in checks)
            state = "hold" if gaps else "breach" if hit else "within_target"
            if record(
                conn,
                t,
                eq,
                actor,
                "report/" + a.isoformat() + "/" + b.isoformat(),
                dict(
                    report=row["id"],
                    state=state,
                    gaps=gaps,
                    evaluations=ids,
                    sources=sorted(quality["source_ids"] + machine["source_ids"]),
                    start=supervisor.iso(a),
                    end=supervisor.iso(b),
                ),
                clock,
            ):
                changed += 1
                breaches += hit
            held += bool(gaps)
        updates = follow(conn, t, eq, actor, clock)
    return dict(
        checked=len(rows),
        changed=changed,
        breaches=breaches,
        held=held,
        followups=updates,
        coverage="observed" if rows else "no_recent_reports",
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--equipment", choices=sorted(PROFILES), required=True)
    parser.add_argument("--once", action="store_true")
    parser.add_argument(
        "--as-of",
        type=datetime.fromisoformat,
        help="Fixture clock with UTC offset, only for --once",
    )
    args = parser.parse_args()
    if args.as_of and (not args.once or args.as_of.tzinfo is None):
        parser.error("Fixture clock requires --once and an explicit offset.")
    if (
        sys.stdin.isatty()
        or os.getenv("APP_MODE") != "synthetic"
        or os.getenv("AUTH_MODE") != "verified"
        or os.getenv("OPERATOR_OBSERVER") != "1"
        or os.getenv("OPERATOR_REHEARSAL") != "1"
    ):
        parser.error(
            "Requires the isolated verified observer and a protected authorization pipe."
        )
    engine = build_engine(os.environ["DATABASE_URL"])
    try:
        if not enabled(engine):
            raise RuleError("observer_disabled")
        verifier, _ = settings()
        auth = sys.stdin.readline(16385).rstrip("\r\n")
        if not auth or len(auth) > 16384:
            raise RuleError("authorization_required")
        while True:
            print(
                json.dumps(
                    poll(
                        engine,
                        verifier,
                        auth,
                        args.equipment,
                        args.as_of or datetime.now(timezone.utc),
                    )
                ),
                flush=True,
            )
            if args.once:
                break
            time.sleep(30)
    except (RuleError, IdentityError, RuntimeError, SQLAlchemyError):
        raise SystemExit(
            "Observer stopped. Check authorization and synthetic evidence."
        ) from None
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
