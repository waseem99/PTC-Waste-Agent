"""Synthetic-only, bounded technical library. Never load private instructions into this workspace."""

import base64
import json
import re
from functools import lru_cache
from io import BytesIO
from typing import Literal

from openpyxl import Workbook
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from backend.agents import adaptive, investigation
from backend.ingestion.action_book import SHEETS, ReviewError, changes, parse_book
from backend.ingestion.fleet import PROFILES
from backend.intelligence.admin import known
from backend.intelligence.cases import audit, authorize
from backend.intelligence.common import (
    RuleError,
    digest,
    encoded,
    reflected,
    timestamp,
    uid,
    write_tx,
)

BOOK = "studio_book"
RUN = "studio_run"
ZONES = {
    "Intake": (
        "Input record mismatch",
        "Compare the batch reference with the sample record.",
    ),
    "Transfer": (
        "Timing discrepancy",
        "Compare logged timestamps with the event record.",
    ),
    "Inspection": (
        "Unconfirmed sample label",
        "Request an independent sample classification.",
    ),
    "Output": (
        "Duplicate observation",
        "Compare observation identifiers with the original report.",
    ),
}
PROOF = "Record the evidence reference for independent review."
CHECK = "Confirm a comparable follow-up report and quality review."
RULES = {
    "Unconfirmed": "Request a quality review",
    "Damage": "Refer to authorized maintenance",
    "Material": "Refer to the material owner and quality team",
    "Contamination": "Stop guidance and escalate to the site quality hold process",
    "Deviation": "Refer to authorized personnel",
    "Recurrence": "Request a structured root cause review",
    "Persistence": "Continue investigation",
    "Migration": "Reassess other defects",
    "Sustained": "Require independent review",
    "Unknown": "Request more evidence",
    "Multiple": "Evaluate one hypothesis at a time",
    "Supported": "Retrieve only the reviewed evidence step",
}


@lru_cache
def sample(revision=False, guided=False):
    book = Workbook()
    book.remove(book.active)
    for name, (_, header) in SHEETS.items():
        sh = book.create_sheet(name)
        sh.append(header.split("|"))
        sh.freeze_panes = "A2"
    actions, maps, pairs, events, params, rules, notes = book.worksheets
    for i, (zone, (cause, inspection)) in enumerate(ZONES.items(), 1):
        actions.append(
            [
                f"TEST-{i:02}",
                " / ".join(PROFILES),
                "DEMO",
                "Demo evidence",
                zone,
                cause,
                inspection,
                PROOF,
                CHECK,
                "Training draft",
            ]
        )
        params.append([zone, "Sample index 20-80" if guided else "Sample reference"])
    for machine in PROFILES:
        for ch in (1, 2):
            tag = "D-A" if ch == 1 else "D-B"
            maps.append(
                [
                    machine,
                    "DEMO",
                    ch,
                    tag,
                    60 if ch == 1 else 40,
                    0.6 if ch == 1 else 0.4,
                    "P1" if ch == 1 else "P2",
                    "TEST-02, TEST-01, TEST-03, TEST-04"
                    if revision and ch == 1
                    else "TEST-01, TEST-02, TEST-03, TEST-04",
                ]
            )
    pairs.append(["D-A + D-B", "Inspection", "Compare sample records"])
    events.append(["Restart", "Transfer", "Compare event records"])
    events.append(["Batch change", "Intake", "Compare batch records"])
    events.append(["Duplicate signal", "Output", "Compare references"])
    ruleset = dict(RULES)
    if guided:
        ruleset.update(
            Sustained=investigation.EXTRA_REVIEW, Multiple=investigation.COMPARE
        )
    for item in ruleset.items():
        rules.append(item)
    notes.append(["Scope", "Synthetic rehearsal only"])
    for sh in book:
        for col in sh.columns:
            sh.column_dimensions[col[0].column_letter].width = min(
                54, max(len(str(c.value)) for c in col) + 3
            )
    stream = BytesIO()
    book.save(stream)
    return stream.getvalue()


def check(value, code="synthetic_template_required"):
    if not value:
        raise RuleError(code)


@lru_cache
def template():
    return parse_book(sample())


def scope_book(book, eq):
    """No free-form strings, customer identifiers or technical instructions on this route."""
    ref = template()["sections"]
    s = book["sections"]
    investigation.policy(s, ref)
    for name in ("pairs", "events"):
        for key, record in s[name].items():
            check(
                record[0] in ZONES and record[1] in [v[1] for v in ref[name].values()]
            )
            if name == "events":
                check(key in ref[name])
            else:
                check(re.fullmatch(r"D-[A-Z0-9]{1,5} \+ D-[A-Z0-9]{1,5}", key))
    for code, a in s["actions"].items():
        check(
            re.fullmatch("TEST-[0-9]{2,5}", code)
            and a["component"] in ZONES
            and set(a["machines"]) <= set(PROFILES)
            and a["equipment"] == "DEMO"
            and a["family"] == "Demo evidence"
            and a["supplied_status"] == "Training draft"
        )
        check(
            (a["hypothesis"], a["inspection"]) == ZONES[a["component"]]
            and a["action"] == PROOF
            and a["verification"] == CHECK
        )
    for m in s["mappings"].values():
        check(
            m["machine"] in PROFILES
            and re.fullmatch("D-[A-Z0-9]{1,5}", m["tag"])
            and m["channel"] in ("1", "2")
        )
    maps = {k: r for k, r in s["mappings"].items() if r["machine"] == eq}
    check(maps, "no_machine_mapping")
    ids = {a for r in maps.values() for a in r["actions"]}
    for m in maps.values():
        zones = [s["actions"][a]["component"] for a in m["actions"]]
        check(len(zones) == len(set(zones)), "duplicate_station_path")
    for pair in s["pairs"]:
        a, b = pair.split(" + ")
        check(a != b and f"{b} + {a}" not in s["pairs"], "conflicting_pair")
    return {**s, "mappings": maps, "actions": {k: s["actions"][k] for k in sorted(ids)}}


def versions(conn, table, eq, kind, key=None):
    q = select(table).where(table.c.equipment_id == eq, table.c.kind == kind)
    if key is not None:
        q = q.where(table.c.config_key == key)
    return [
        dict(r, payload=json.loads(r["payload"]))
        for r in conn.execute(q.order_by(table.c.version.desc())).mappings()
    ]


def active(books, eq, pin=None):
    if pin == 0 or (not books and pin is None):
        return 0, scope_book(template(), eq)
    if pin is None:
        candidates = [r for r in books if r["status"] in {"published", "withdrawn"}]
        if not candidates:
            return 0, scope_book(template(), eq)
        pin = candidates[0]["version"]
    for row in books:
        if row["version"] == pin and row["status"] == "published":
            p = row["payload"]
            check(digest(p["sections"]) == p["fingerprint"], "library_integrity")
            return pin, p["sections"]
    return pin, None


def store(conn, t, eq, actor, kind, key, version, status, payload):
    ident = uid()
    conn.execute(
        t["configuration_versions"]
        .insert()
        .values(
            id=ident,
            equipment_id=eq,
            actor=actor,
            kind=kind,
            config_key=key,
            version=version,
            status=status,
            payload=encoded(payload),
            created_at=timestamp(),
        )
    )
    return ident


def revise(engine, principal, eq, body):
    op = body.operation
    actor = authorize(
        principal, eq, {"reviewer"} if op in ("approve", "reject") else {"manager"}
    )
    incoming = None
    if op == "stage":
        try:
            parsed = parse_book(base64.b64decode(body.workbook, validate=True))
        except (ReviewError, ValueError):
            raise RuleError("invalid_training_workbook") from None
        incoming = scope_book(parsed, eq)
    with write_tx(engine) as conn:
        known(conn, "equipment", eq)
        t = reflected(conn, "configuration_versions", "audit_events")
        tab = t["configuration_versions"]
        books = versions(conn, tab, eq, BOOK)
        latest, base = active(books, eq)
        if incoming:
            fingerprint = digest(incoming)
            check(latest == body.version, "version_conflict")
            for prev in books:
                if (
                    prev["payload"]["fingerprint"] == fingerprint
                    and prev["status"] in {"pending", "approved", "published"}
                    and (prev["version"] == latest or prev["payload"]["base"] == latest)
                ):
                    return prev["id"]
            check(not base or digest(base) != fingerprint, "no_changes")
            delta = changes(
                {"sections": base} if base else None, {"sections": incoming}
            )
            version = books[0]["version"] + 1 if books else 1
            from backend.agents.operations import simulate_revision

            payload = dict(
                preview=simulate_revision(conn, eq, incoming, base, tab),
                source=parsed["sha256"],
                sections=incoming,
                base=latest,
                delta=delta,
                rehearsal=rehearse(incoming, base),
                fingerprint=fingerprint,
            )
            ident = store(
                conn, t, eq, actor, BOOK, "training", version, "pending", payload
            )
        else:
            row = next((b for b in books if b["version"] == body.version), None)
            check(row, "unknown_revision")
            ident = row["id"]
            payload = row["payload"]
            check(
                digest(payload["sections"])
                == body.fingerprint
                == payload["fingerprint"],
                "version_conflict",
            )
            required, status = {
                "approve": ("pending", "approved"),
                "reject": ("pending", "rejected"),
                "publish": ("approved", "published"),
                "withdraw": ("published", "withdrawn"),
            }[op]
            if row["status"] == status:
                return ident
            check(row["status"] == required, "invalid_transition")
            if op in ("approve", "publish"):
                check(latest == payload["base"], "version_conflict")
                report = rehearse(payload["sections"], base)
                check(report == payload.get("rehearsal", report), "rehearsal_changed")
                if op == "approve" and report["removed"]:
                    check(body.accept_removals, "review_removals")
                if op == "approve":
                    payload["removals_reviewed"] = bool(report["removed"])
                check(
                    not report["removed"] or payload.get("removals_reviewed"),
                    "review_removals",
                )
            if op in ("approve", "reject"):
                check(actor != row["actor"], "independent_review_required")
                payload["reviewer"] = actor
            if op == "publish":
                check(
                    actor != payload["reviewer"]
                    and latest == payload["base"]
                    and row["version"] > latest,
                    "version_conflict",
                )
            conn.execute(
                tab.update()
                .where(tab.c.id == ident)
                .values(
                    status=status,
                    payload=encoded(payload),
                    **({"published_at": timestamp()} if op == "publish" else {}),
                )
            )
        audit(
            conn,
            t,
            None,
            actor,
            "studio_" + op,
            dict(equipment_id=eq, id=ident, hash=payload["fingerprint"]),
        )
        return ident


def rank(book, tag, channel, companions, event, history):
    mapping = next(
        (
            m
            for m in book["mappings"].values()
            if m["channel"] == channel and m["tag"] == tag
        ),
        None,
    )
    check(mapping, "no_reviewed_path")
    signals = {}
    for key, (zone, reason) in book["pairs"].items():
        names = set(key.split(" + "))
        if tag in names and len(names) == 2 and names <= {tag, *companions}:
            signals.setdefault(zone, []).append(key + " · " + reason)
    if event:
        check(event in book["events"], "unrecognized_event")
        zone, reason = book["events"][event]
        signals.setdefault(zone, []).append(event + " · " + reason)

    def score(key):
        zone = book["actions"][key]["component"]
        return (len(signals.get(zone, [])), history.get(key, 0))

    return [
        dict(
            id=k,
            reasons=signals.get(book["actions"][k]["component"], []),
            prior=history.get(k, 0),
        )
        for k in sorted(mapping["actions"], key=score, reverse=True)
    ]


def rehearse(book, base):
    """Exercise every scoped mapping with and without companion signals, across events."""
    runs = 0
    seen = set()
    for m in book["mappings"].values():
        key = (m["channel"], m["tag"])
        check(
            key not in seen
            and m["actions"]
            and set(m["actions"]) <= book["actions"].keys(),
            "invalid_training_path",
        )
        seen.add(key)
        for other in (
            set(),
            {v["tag"] for v in book["mappings"].values()} - {m["tag"]},
        ):
            for event in ["", *book["events"]]:
                order = rank(book, m["tag"], m["channel"], other, event, {})
                check(
                    sorted(x["id"] for x in order) == sorted(m["actions"]),
                    "invalid_training_path",
                )
                investigation.exercise(book, order)
                runs += 1
    check(runs, "no_reviewed_path")
    removed = []
    for k, m in (base or {}).get("mappings", {}).items():
        remaining = book["mappings"].get(k, {}).get("actions", [])
        for item in sorted(set(m["actions"]) - set(remaining)):
            removed.append(f"{m['tag']} / channel {m['channel']} / {item}")
    return dict(scenarios=runs, removed=sorted(removed))


def current_pair(conn, session):
    from backend.intelligence.targets import source_is_rejected

    ids = session.get("reports", [])
    if len(set(ids)) != 2:
        return False
    t = reflected(conn, "waste_reports", "source_heads")
    w, h = t["waste_reports"], t["source_heads"]
    rows = conn.execute(
        select(w.c.id, w.c.source_id)
        .join(h, h.c.source_id == w.c.source_id)
        .where(w.c.id.in_(ids))
    ).all()
    return {r.id for r in rows} == set(ids) and not any(
        source_is_rejected(conn, r.source_id) for r in rows
    )


def past(outcomes, sessions, scope):
    # Count a case once. Require reviewed, comparable, current evidence and the same revision.
    by_case = {
        r["case_id"]: r
        for r in outcomes
        if r["case_status"] == "closed"
        and r["decision"] == "approve"
        and r["passed"]
        and r["comparable"]
        and r["post_source_current"]
        and r["baseline_source_current"]
        and r["change_pp"] is not None
        and r["change_pp"] < 0
    }
    result = {}
    for case, s in sessions.items():
        if (
            case in by_case
            and s["scope"] == scope
            and s["phase"] == "attested"
            and s.get("report") == by_case[case]["report_id"]
        ):
            key = s["queue"][s["index"]]["id"]
            result[key] = result.get(key, 0) + 1
    return result


def latest_runs(conn, tab, eq):
    result = {}
    for row in versions(conn, tab, eq, RUN):
        result.setdefault(row["config_key"], row["payload"])
    return result


def impact(conn, eq, runs, books):
    """Per reviewed case only. Follow-up reports can overlap between cases."""
    result = {}
    eligible = {k: v for k, v in runs.items() if v["phase"] == "attested"}
    if not eligible:
        return result
    t = reflected(conn, "cases", "case_context", "waste_reports", "source_heads")
    c, x, w, h = [
        t[k] for k in ("cases", "case_context", "waste_reports", "source_heads")
    ]
    query = (
        select(c.c.id, x.c.recurrence_of)
        .join(x, x.c.case_id == c.c.id)
        .where(c.c.equipment_id == eq)
    )
    recurrent = {r.recurrence_of for r in conn.execute(query) if r.recurrence_of}
    closed = conn.scalars(
        select(c.c.id).where(c.c.equipment_id == eq, c.c.status == "closed")
    )
    for cid in closed:
        s = eligible.get(cid)
        if (
            not s
            or not active(books, eq, s["scope"]["edition"])[1]
            or not current_pair(conn, s)
        ):
            continue
        ids = s["baseline"] + s["reports"]
        if len(set(ids)) != 3:
            continue
        try:
            verified = participation(
                conn,
                {
                    "id": cid,
                    "equipment_id": eq,
                    "target_id": conn.scalar(
                        select(c.c.target_id).where(c.c.id == cid)
                    ),
                },
                s,
                s["report"],
            )
        except RuleError:
            continue
        if verified != s["reports"]:
            continue
        found = {
            r.id: r
            for r in conn.execute(
                select(w.c.id, w.c.production, w.c.waste)
                .join(h, h.c.source_id == w.c.source_id)
                .where(w.c.id.in_(ids), w.c.equipment_id == eq)
            )
        }
        if len(found) != 3:
            continue
        before, a, b = [found[k] for k in ids]
        output = a.production + b.production
        waste = a.waste + b.waste
        result[cid] = dict(
            report=s["report"],
            reports=s["reports"],
            production=output,
            waste=waste,
            before_production=before.production,
            before_waste=before.waste,
            units=round(
                (before.waste * output - waste * before.production) / before.production,
                3,
            ),
            recurring=cid in recurrent,
            action=s["queue"][s["index"]]["id"],
        )
    return result


def view(engine, principal, eq, *, pulse_only=False):
    from backend.intelligence.common import begin_read

    authorize(principal, eq, {"manager", "reviewer", "operator"})
    with engine.connect() as conn:
        begin_read(conn)
        known(conn, "equipment", eq)
        tab = reflected(conn, "configuration_versions")["configuration_versions"]
        versions_list = versions(conn, tab, eq, BOOK)
        number, book = active(versions_list, eq)
        runs = investigation.visible(conn, eq, principal, latest_runs(conn, tab, eq))
        for run in runs.values():
            _, pinned = active(versions_list, eq, run["scope"]["edition"])
            run["pinned"] = pinned
            run["decision"] = investigation.decide(run, pinned) if pinned else None
        from backend.agents.team import quality_outcomes

        pulse = investigation.monitor(conn, eq, runs)
        from backend.agents.decisions import recovery

        quality_outcomes(conn, eq, runs, pulse)
        for cid, result in pulse.items():
            result["recovery"] = recovery(runs[cid], result)
        if pulse_only:
            return dict(
                equipment_id=eq,
                pulse=pulse,
                latest=adaptive.latest(conn, eq),
                pending=adaptive.pending(conn, eq, principal),
            )
        from backend.agents.lab import learning

        matches = adaptive.learn(runs, pulse)
        for cid, p in pulse.items():
            runs[cid]["advice"] = adaptive.branches(runs[cid], p, matches[cid])
        return dict(
            edition=number,
            book=book,
            runs=runs,
            pulse=pulse,
            learning=learning(runs, pulse, number),
            effects=impact(conn, eq, runs, versions_list),
            revisions=versions_list if principal.role != "operator" else [],
        )


def participation(conn, case, session, report_id, points=None, *, periods=2):
    """Consecutive, comparable post-action reports, with no observed migration."""
    from backend.intelligence.kpis import summarize
    from backend.intelligence.verification import resolve

    t = reflected(conn, "corrective_actions", "case_context")
    a = t["corrective_actions"]
    x = t["case_context"]
    action = (
        conn.execute(
            select(a)
            .where(a.c.case_id == case["id"])
            .order_by(a.c.created_at.desc(), a.c.id.desc())
            .limit(1)
        )
        .mappings()
        .one()
    )
    context = conn.execute(select(x).where(x.c.case_id == case["id"])).mappings().one()
    measurement = resolve(conn, case, action, report_id)

    start, end = context["starts_at"], context["ends_at"]
    post = measurement["starts_at"]
    duration = end - start
    tag = session["scope"]["tag"]

    def read(a, b):
        data = summarize(conn, case["equipment_id"], a, b)
        check(
            data["complete"]
            and data["tags_complete"]
            and data["valid_counts"]
            and not data["zero_window"]
            and "latest_source_rejected" not in data["warnings"]
            and len(data["raw_reports"]) == 1,
            "comparable_reports_required",
        )
        row = data["raw_reports"][0]
        if points is not None:
            points.append(
                dict(
                    report=row["id"],
                    source=row["source_id"],
                    production=row["production"],
                    waste=row["waste"],
                    quantity=row["tags"].get(tag),
                    starts_at=a.isoformat() + "Z",
                )
            )
        return row

    baseline = read(start, end)
    check([baseline["id"]] == session["baseline"], "updated_evidence")
    check(baseline["tags"].get(tag, 0) > 0, "tag_evidence_required")
    ids = []
    check(2 <= periods <= 6, "invalid_watch_length")
    for i in range(periods):
        at = post + i * duration
        r = read(at, at + duration)
        check(measurement["passed"], "continue_investigation")
        check(set(r["tags"]) == set(baseline["tags"]), "tag_coverage_changed")
        check(
            r["tags"][tag] * baseline["production"]
            < baseline["tags"][tag] * r["production"]
            and r["waste"] * baseline["production"]
            < baseline["waste"] * r["production"],
            "improvement_not_sustained",
        )
        check(
            all(
                n * baseline["production"] <= baseline["tags"][k] * r["production"]
                for k, n in r["tags"].items()
            ),
            "other_defect_increased",
        )
        value = r["tags"][context["defect_id"]] if context["defect_id"] else r["waste"]
        check(
            value * 100 <= measurement["threshold"] * r["production"], "above_threshold"
        )
        ids.append(r["id"])
    return ids


def require_review(conn, case, operation, report_id=None):
    # Existing investigations without a studio session follow their original review policy.
    tab = reflected(conn, "configuration_versions")["configuration_versions"]
    eq = case["equipment_id"]
    rows = versions(conn, tab, eq, RUN, case["id"])
    if not rows:
        return
    state = rows[0]["payload"]
    _, book = active(versions(conn, tab, eq, BOOK), eq, state["scope"]["edition"])
    check(book, "withdrawn_guidance")
    if operation == "record_action":
        check(
            state["phase"] == "supported"
            and state["case_version"] == case["row_version"],
            "confirm_evidence_first",
        )
        check(adaptive.baseline_matches(conn, case, state), "updated_evidence")
    else:
        check(
            state["phase"] == "attested"
            and state["case_version"] == case["row_version"]
            and state["report"] == report_id,
            "independent_quality_review_required",
        )
        check(
            participation(conn, case, state, report_id) == state["reports"],
            "updated_evidence",
        )


def advance_studio(engine, principal, eq, body):
    from backend.intelligence.advanced import action_outcomes
    from backend.intelligence.kpis import summarize

    op = body.operation
    actor = authorize(
        principal, eq, {"reviewer"} if op == "attest" else {"operator", "manager"}
    )
    history = action_outcomes(engine, eq) if op in ("begin", "observe") else {}
    recurring = {r["recurrence_of"] for r in history.get("recurrences", [])}
    outcomes = [r for r in history.get("outcomes", []) if r["case_id"] not in recurring]
    with write_tx(engine) as conn:
        t = reflected(
            conn, "configuration_versions", "audit_events", "cases", "case_context"
        )
        tab = t["configuration_versions"]
        c, x = t["cases"], t["case_context"]
        case = (
            conn.execute(
                select(c, x)
                .join(x, x.c.case_id == c.c.id)
                .where(c.c.id == body.case_id, c.c.equipment_id == eq)
            )
            .mappings()
            .first()
        )
        check(case, "unknown_case")
        check(principal.role != "operator" or actor == case["owner"], "forbidden")
        existing = versions(conn, tab, eq, RUN, body.case_id)
        token = digest([actor, body.model_dump()])
        if existing and existing[0]["payload"]["token"] == token:
            return existing[0]["id"]
        check(
            case["row_version"] == body.case_version and len(existing) == body.version,
            "version_conflict",
        )
        check(
            case["status"]
            == ("awaiting_verification" if op == "attest" else "investigating"),
            "invalid_transition",
        )
        books = versions(conn, tab, eq, BOOK)
        state = existing[0]["payload"] if existing else None

        def ordered(scope, book, event):
            data = summarize(conn, eq, case["starts_at"], case["ends_at"])
            check(
                data["complete"]
                and data["tags_complete"]
                and data["valid_counts"]
                and not data["zero_window"]
                and "latest_source_rejected" not in data["warnings"],
                "incomplete_evidence",
            )
            tags = {r["defect_id"] for r in data["pareto"] or [] if r["quantity"] > 0}
            check(
                scope["tag"] in tags and case["defect_id"] in {None, scope["tag"]},
                "tag_evidence_required",
            )
            sessions = latest_runs(conn, tab, eq)
            prior = past(
                outcomes,
                {
                    k: s
                    for k, s in sessions.items()
                    if s["scope"] == scope and current_pair(conn, s)
                },
                scope,
            )
            return rank(
                book,
                scope["tag"],
                scope["channel"],
                tags - {scope["tag"]},
                event,
                prior,
            ), data["report_ids"]

        if op == "begin":
            edition, book = active(books, eq)
            check(edition == body.edition and book, "version_conflict")
            check(
                not state or state["case_version"] != body.case_version,
                "invalid_transition",
            )
            check(
                case["starts_at"] and case["ends_at"] and case["target_id"],
                "measured_case_required",
            )
            scope = dict(
                edition=edition, tag=body.tag, channel=body.channel, sku=body.sku
            )
            queue, baseline = ordered(scope, book, body.event)
            if body.origin_report:
                check(baseline == [body.origin_report], "handoff_changed")
            state = dict(
                scope=scope,
                queue=queue,
                readings={},
                index=0,
                phase="physical",
                trail=[],
                event=body.event,
                baseline=baseline,
                starts_at=case["starts_at"].isoformat(),
                ends_at=case["ends_at"].isoformat(),
                case_id=case["id"],
                recurrence=bool(case["recurrence_of"]),
            )
        else:
            check(state, "no_investigation")
            _, book = active(books, eq, state["scope"]["edition"])
            check(book, "withdrawn_guidance")
            prior_action = state["queue"][state["index"]]["id"]
            phase = state["phase"]
            if op == "attest":
                check(
                    phase == "supported"
                    and body.quality_pass
                    and body.same_scope
                    and actor != case["owner"],
                    "independent_quality_review_required",
                )
                if investigation.decide(state, book)["extra_review"]:
                    check(body.evidence.strip(), "review_reference_required")
                state.update(
                    phase="attested",
                    report=body.report_id,
                    reports=participation(conn, case, state, body.report_id),
                )
            else:
                check(
                    state["case_version"] == body.case_version
                    and phase in {"physical", "review", "paused"},
                    "invalid_transition",
                )
                if op in {"physical", "continue", "exclude", "support"}:
                    check(
                        adaptive.baseline_matches(conn, case, state), "updated_evidence"
                    )
                if op == "pause" and phase != "paused":
                    state.update(phase="paused", resume=phase)
                elif op == "continue" and phase == "paused":
                    state["phase"] = state.pop("resume")
                elif op == "physical" and phase == "physical":
                    state["phase"] = "review"
                elif op in {"measure", "correct"} and phase == "review":
                    _, ids = ordered(state["scope"], book, state["event"])
                    check(ids == state["baseline"], "updated_evidence")
                    investigation.record(state, book, body)
                elif op == "observe" and phase == "review":
                    investigation.confirm(state, book, body)
                    check(
                        body.evidence.strip() and body.event != state["event"],
                        "new_observation_required",
                    )
                    ranked, ids = ordered(state["scope"], book, body.event)
                    check(ids == state["baseline"], "updated_evidence")
                    excluded = state["queue"][: state["index"]]
                    removed = {q["id"] for q in excluded}
                    state["queue"] = excluded + [
                        q for q in ranked if q["id"] not in removed
                    ]
                    state["event"] = body.event
                elif op == "exclude" and phase == "review":
                    investigation.confirm(state, book, body)
                    if state["index"] + 1 < len(state["queue"]):
                        state["index"] += 1
                    else:
                        state.update(phase="refer", reason="Unknown")
                elif op == "support" and phase == "review" and body.evidence.strip():
                    investigation.confirm(state, book, body)
                    state["phase"] = "supported"
                elif op == "refer" and body.reason in {
                    "Unconfirmed",
                    "Damage",
                    "Contamination",
                    "Material",
                    "Deviation",
                    "Recurrence",
                    "Unknown",
                }:
                    state.update(phase="refer", reason=body.reason)
                else:
                    raise RuleError("invalid_transition")
        state["trail"].append(
            dict(
                operation=op,
                actor=actor,
                evidence=body.evidence
                if op
                in {
                    "observe",
                    "support",
                    "exclude",
                    "refer",
                    "measure",
                    "correct",
                    "attest",
                }
                else "",
                reading=body.reading if op in {"measure", "correct"} else None,
                component=body.component if op in {"measure", "correct"} else None,
                comparison=body.comparison if op in {"support", "exclude"} else "",
                event=state["event"],
                time=timestamp(),
                action=state["queue"][0]["id"] if op == "begin" else prior_action,
            )
        )
        state.update(
            version=body.version + 1, case_version=body.case_version, token=token
        )
        ident = store(
            conn, t, eq, actor, RUN, case["id"], state["version"], state["phase"], state
        )
        audit(
            conn,
            t,
            case["id"],
            actor,
            "studio_" + op,
            dict(id=ident, version=state["version"], equipment_id=eq),
        )
        return ident


class Revision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equipment_id: str
    role: Literal["manager", "reviewer"]
    operation: Literal["stage", "approve", "reject", "publish", "withdraw"]
    version: int = Field(strict=True, ge=0)
    workbook: str = Field(default="", max_length=64000)
    fingerprint: str = ""
    accept_removals: bool = Field(default=False, strict=True)


class Step(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equipment_id: str
    role: Literal["manager", "reviewer", "operator"]
    operation: Literal[
        "begin",
        "physical",
        "measure",
        "correct",
        "observe",
        "exclude",
        "support",
        "pause",
        "continue",
        "refer",
        "attest",
    ]
    case_id: str
    case_version: int = Field(strict=True, ge=1)
    version: int = Field(strict=True, ge=0)
    edition: int = Field(default=0, strict=True, ge=0)
    tag: str = Field(default="", max_length=12)
    channel: Literal["1", "2"] = "1"
    sku: Literal["Sample A", "Sample B"] = "Sample A"
    event: str = Field(default="", max_length=32)
    reason: str = Field(default="", max_length=32)
    evidence: str = Field(default="", max_length=160)
    reading: int | None = Field(default=None, strict=True, ge=0, le=100)
    component: str = Field(default="", max_length=24)
    comparison: str = Field(default="", max_length=160)
    quality_pass: bool = Field(default=False, strict=True)
    same_scope: bool = Field(default=False, strict=True)
    report_id: str = ""
    origin_report: str = Field(default="", max_length=128)
