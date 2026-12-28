"""Opt-in, local synthetic observation service. No provider, operator action or cloud scheduler."""

import argparse
from collections import Counter, defaultdict
from datetime import datetime
import json
import os
import time
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from backend.agents import adaptive, investigation, studio, supervisor
from backend.db import build_engine
from backend.ingestion.fleet import PROFILES
from backend.intelligence.cases import Principal, audit, authorize
from backend.intelligence.common import (
    RuleError,
    begin_read,
    digest,
    reflected,
    timestamp,
    utc,
    write_tx,
)

KIND = "agent_observation"
ROLES = {"operator", "manager", "reviewer"}
SERVICE = Principal("training-monitor", "manager", frozenset(PROFILES))


def correlate(plan):
    """Require the same tag in both sources in the same elevated clock hour."""
    if plan["gaps"]:
        return []
    found = []
    for h in plan["hours"][8:]:
        if not h or not h["above"] or h["stops"] is None or not h["quality"]:
            continue
        for tag, n in (h["tags"] or {}).items():
            if n > 0 and (h["observations"] or {}).get(tag, 0) > 0:
                found.append(
                    dict(
                        at=h["time"],
                        tag=tag,
                        report=h["report"],
                        stopped=h["stops"] > 0,
                    )
                )
    return found


def common(lines):
    if (
        len(lines) != 4
        or set(lines) != set(PROFILES)
        or any(v["gaps"] for v in lines.values())
        or len({v["end"] for v in lines.values()}) != 1
    ):
        return None
    seen = defaultdict(set)
    for eq, data in lines.items():
        for h in data["matches"]:
            seen[(h["at"], h["tag"])].add(eq)
    return [
        dict(at=at, tag=tag, lines=sorted(ids))
        for (at, tag), ids in sorted(seen.items())
        if len(ids) > 1
    ]


def window_count():
    value = os.getenv("DEMO_WATCH_PERIODS", "2")
    if value not in {"2", "3", "4", "5", "6"}:
        raise RuleError("invalid_watch_length")
    return int(value)


def follow(conn, eq, runs, records, periods):
    results = Counter()
    if not runs:
        return {}
    tab = reflected(conn, "cases")["cases"]
    cases = {
        r["id"]: r
        for r in conn.execute(select(tab).where(tab.c.equipment_id == eq)).mappings()
    }
    for cid, p in records.items():
        if p["status"] in {"reassess", "recurrence"}:
            results["failed"] += 1
        elif (
            p["status"] in {"review", "decision", "submit", "verified"}
            and p["case_status"] != "investigating"
        ):
            if len(p["points"]) < 3:
                results["waiting"] += 1
                continue
            try:
                studio.participation(
                    conn,
                    cases[cid],
                    runs[cid],
                    p["points"][1]["report"],
                    periods=periods,
                )
                results["sustained"] += 1
            except RuleError as exc:
                results[
                    "failed"
                    if str(exc)
                    in {
                        "above_threshold",
                        "other_defect_increased",
                        "improvement_not_sustained",
                        "continue_investigation",
                    }
                    else "waiting"
                ] += 1
        elif p["status"] == "wait":
            results["waiting"] += 1
    return dict(results)


def inspect(conn, eq, actor, periods):
    authorize(actor, eq, ROLES)
    tab = reflected(conn, "configuration_versions")["configuration_versions"]
    books = studio.versions(conn, tab, eq, studio.BOOK)
    edition, book = studio.active(books, eq)
    runs = investigation.visible(conn, eq, actor, studio.latest_runs(conn, tab, eq))
    for run in runs.values():
        _, run["pinned"] = studio.active(books, eq, run["scope"]["edition"])
    pulse = investigation.monitor(conn, eq, runs)
    pending = adaptive.pending(conn, eq, actor)
    count = Counter(p["status"] for p in pulse.values())
    watch = follow(conn, eq, runs, pulse, periods)
    flags = sum(
        count[k] for k in ("deviation", "refer", "changed", "withdrawn", "restart")
    ) + watch.get("failed", 0)
    latest = adaptive.latest(conn, eq)
    record = dict(
        evidence=digest(
            sorted(
                (cid, r["version"], pulse[cid]["case_version"])
                for cid, r in runs.items()
                if cid in pulse
            )
        ),
        open=pending["count"],
        recurring=pending["recurring"],
        edition=edition,
        flags=flags,
        watch=watch,
        periods=periods,
        pending=dict(count),
        matches=[],
        end=None,
        order=["coverage"],
        gaps=["hourly reports"],
        current=None,
        previous=None,
        stops=None,
        leaders=[],
        sources=[],
        reports=[],
        rising=False,
    )
    if latest:
        end = utc(datetime.fromisoformat(latest["end"]))
        rows, stops, sources = supervisor.evidence(conn, eq, end)
        from backend.agents import decisions, team

        record["decision"] = decisions.assess(rows, end, team.policy(), book)
        plan = supervisor.analyze(
            eq,
            end,
            rows,
            stops,
            sources,
            book,
            dict(open=pending["count"], recurrence=pending["recurring"]),
        )
        record.update(
            end=latest["end"],
            current=plan["current"],
            previous=plan["previous"],
            order=plan["order"],
            gaps=plan["gaps"],
            stops=plan["checks"]["stops"],
            matches=correlate(plan),
            leaders=plan["checks"]["leaders"],
            sources=sources,
            reports=latest["reports"],
            rising=plan["signals"]["rising"],
        )
    record["next"] = (
        "escalate"
        if flags
        else "coverage"
        if record["gaps"]
        else "recurrence"
        if pending["recurring"]
        else record["order"][0]
    )
    return record


def history(conn, tab, eq, limit):
    rows = conn.execute(
        select(tab)
        .where(
            tab.c.equipment_id == eq,
            tab.c.kind == KIND,
            tab.c.actor == SERVICE.actor,
            tab.c.config_key == "brief",
        )
        .order_by(tab.c.version.desc())
        .limit(limit)
    ).mappings()
    return [
        dict(line=eq, version=r["version"], **json.loads(r["payload"])) for r in rows
    ]


def activity(engine, role):
    if role not in ROLES:
        raise RuleError("forbidden")
    principal = Principal("demo-" + role, role, frozenset(PROFILES))
    with engine.connect() as conn:
        begin_read(conn)
        tab = reflected(conn, "configuration_versions")["configuration_versions"]
        lines = {eq: inspect(conn, eq, principal, window_count()) for eq in PROFILES}
        saved = (
            []
            if role == "operator"
            else [r for eq in PROFILES for r in history(conn, tab, eq, 6)]
        )
        saved.sort(key=lambda r: r["at"], reverse=True)
        for r in saved:
            r["current"] = r["fingerprint"] == digest(lines[r["line"]])
        return dict(lines=lines, common=common(lines), history=saved)


def enabled():
    return (
        os.getenv("APP_MODE") == "synthetic"
        and os.getenv("AUTH_MODE", "demo") == "demo"
        and os.getenv("DEMO_MONITOR_ENABLED") == "1"
        and os.getenv("DEMO_WRITE_ENABLED") == "1"
        and not os.getenv("PARTIAL_SCOPE_REVIEW_CONFIG")
    )


def cycle(engine, now=None):
    if not enabled() or engine.dialect.name != "sqlite":
        raise RuleError("synthetic_monitor_disabled")
    now = now or timestamp()
    hour = now.strftime("%Y-%m-%dT%H")
    changed = 0
    with write_tx(engine) as conn:
        tables = reflected(conn, "configuration_versions", "audit_events")
        for eq in PROFILES:
            studio.known(conn, "equipment", eq)
            data = inspect(conn, eq, SERVICE, window_count())
            code = digest(data)
            prior = history(conn, tables["configuration_versions"], eq, 1)
            if (
                prior
                and prior[0]["fingerprint"] == code
                and prior[0]["at"][:13] == hour
            ):
                continue
            version = prior[0]["version"] + 1 if prior else 1
            payload = dict(at=supervisor.iso(now), fingerprint=code, brief=data)
            studio.store(
                conn,
                tables,
                eq,
                SERVICE.actor,
                KIND,
                "brief",
                version,
                "observed",
                payload,
            )
            audit(
                conn,
                tables,
                None,
                SERVICE.actor,
                "advisory_refresh",
                dict(equipment=eq, version=version, fingerprint=code),
            )
            changed += 1
    return dict(changed=changed, checked=len(PROFILES), at=supervisor.iso(now))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--seconds", type=int, default=300)
    args = parser.parse_args()
    if not enabled() or not 30 <= args.seconds <= 3600:
        parser.error(
            "Enable the isolated synthetic monitor and select 30–3600 seconds."
        )
    engine = build_engine()
    try:
        while True:
            try:
                print(json.dumps(cycle(engine)), flush=True)
            except (RuleError, SQLAlchemyError):
                if args.once:
                    raise SystemExit("Synthetic assessment unavailable.") from None
                print("Assessment unavailable. Retrying next interval.", flush=True)
            if args.once:
                break
            time.sleep(args.seconds)
    finally:
        engine.dispose()


def simulate_revision(conn, eq, book, base, tab):
    """Replay active historical reports, not operator responses, with no persistence of inputs."""
    from backend.ingestion.runtime import active_facts
    from backend.intelligence.kpis import summarize

    # The candidate is machine-specific. Evaluate the latest 16 reports regardless of case count.
    tables = reflected(conn, "waste_reports", "source_heads")
    w = tables["waste_reports"]
    rows = (
        conn.execute(
            active_facts(tables, "waste")
            .where(w.c.equipment_id == eq)
            .order_by(w.c.ends_at.desc(), w.c.id)
            .limit(16)
        )
        .mappings()
        .all()
    )
    diagnostics = supervisor.knowledge(book)
    result = dict(
        reports=0,
        skipped=0,
        comparisons=0,
        changed=0,
        added=0,
        removed=0,
        unknown=[],
        conflicts=diagnostics["conflicts"],
        duplicates=diagnostics["duplicates"],
        examples=[],
        affected_sessions=0,
        parameter_changes=0,
    )

    def paths(candidate, tags):
        if not candidate:
            return {}
        return {
            (m["tag"], m["channel"]): [
                item["id"]
                for item in studio.rank(
                    candidate, m["tag"], m["channel"], tags - {m["tag"]}, "", {}
                )
            ]
            for m in candidate["mappings"].values()
            if m["tag"] in tags
        }

    unseen = set()
    for r in rows:
        a, b = r["starts_at"], r["ends_at"]
        data = summarize(conn, eq, a, b)
        if (
            not data["complete"]
            or not data["tags_complete"]
            or not data["valid_counts"]
            or data["zero_window"]
            or data["report_ids"] != [r["id"]]
            or "latest_source_rejected" in data["warnings"]
        ):
            result["skipped"] += 1
            continue
        result["reports"] += 1
        tags = {k for k, n in data["raw_reports"][0]["tags"].items() if n > 0}
        prev, new = paths(base, tags), paths(book, tags)
        unseen.update(tags - {k[0] for k in new})
        for k in sorted(set(prev) | set(new)):
            result["comparisons"] += 1
            if prev.get(k) == new.get(k):
                continue
            kind = (
                "added" if k not in prev else "removed" if k not in new else "changed"
            )
            result[kind] += 1
            if len(result["examples"]) < 4:
                result["examples"].append(
                    dict(
                        at=supervisor.iso(a),
                        tag=k[0],
                        channel=k[1],
                        before=prev.get(k, []),
                        after=new.get(k, []),
                    )
                )
    result["unknown"] = sorted(unseen)
    previous_parameters = (base or {}).get("parameters", {})
    result["parameter_changes"] = sum(
        previous_parameters.get(key) != book["parameters"].get(key)
        for key in previous_parameters.keys() | book["parameters"].keys()
    )
    for s in studio.latest_runs(conn, tab, eq).values():
        m = next(
            (
                m
                for m in book["mappings"].values()
                if m["tag"] == s["scope"]["tag"]
                and m["channel"] == s["scope"]["channel"]
            ),
            None,
        )
        if (
            not m
            or any(q["id"] not in m["actions"] for q in s["queue"])
            or any(
                zone not in book["parameters"]
                or (band := investigation.limits(book["parameters"][zone][0])) is None
                or not band[0] <= saved["value"] <= band[1]
                for zone, saved in s.get("readings", {}).items()
            )
        ):
            result["affected_sessions"] += 1
    return result


if __name__ == "__main__":
    main()
