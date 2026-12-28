"""Read-only case decisions and bounded training observations for synthetic sessions."""

import re
from sqlalchemy import select
from backend.intelligence.common import RuleError, reflected
from backend.intelligence.verification import evidence_candidates

EXTRA_REVIEW = "Require independent review with sample reference"
COMPARE = "Require comparison of competing observations"


def require(value, reason):
    if not value:
        raise RuleError(reason)


def limits(name):
    if name == "Sample reference":
        return None
    match = re.fullmatch(r"Sample index (0|[1-9][0-9]?)-(100|[1-9][0-9]?)", name)
    require(match and int(match[1]) < int(match[2]), "invalid_training_band")
    return [int(match[1]), int(match[2])]


def policy(sections, ref):
    require(
        sections["notes"] == ref["notes"]
        and sections["parameters"].keys() == ref["parameters"].keys()
        and sections["rules"].keys() == ref["rules"].keys(),
        "synthetic_template_required",
    )
    for row in sections["parameters"].values():
        limits(row[0])
    for name, row in sections["rules"].items():
        if row != ref["rules"][name]:
            require(
                (name, row[0]) in {("Sustained", EXTRA_REVIEW), ("Multiple", COMPARE)},
                "synthetic_template_required",
            )


def decide(state, book):
    """Every decision is derived from the pinned edition, never a client score."""
    queue = state["queue"][state["index"] :]
    component = book["actions"][queue[0]["id"]]["component"]
    band = limits(book["parameters"][component][0])
    values = state.get("readings", {})
    competing = sorted(
        {book["actions"][q["id"]]["component"] for q in queue if q["reasons"]}
    )
    if len(competing) < 2:
        competing = []
    compare = bool(competing and book["rules"]["Multiple"][0] == COMPARE)
    extra = book["rules"]["Sustained"][0] == EXTRA_REVIEW
    current = values.get(component, {}).get("value")
    status = state["phase"]
    if status == "review":
        if band and current is None:
            status = "missing"
        elif band and not band[0] <= current <= band[1]:
            status = "deviation"
        elif compare:
            status = "compare"
    return dict(
        component=component,
        band=band,
        value=current,
        status=status,
        competing=competing,
        comparison=compare,
        extra_review=extra,
    )


def record(state, book, body):
    d = decide(state, book)
    zone = d["component"]
    require(body.component == zone, "station_changed")
    require(
        d["band"] and body.reading is not None and body.evidence.strip(),
        "reading_reference_required",
    )
    values = state.setdefault("readings", {})
    prev = values.get(zone)
    if body.operation == "measure":
        require(not prev, "explicit_correction_required")
    else:
        require(
            prev
            and prev["value"] != body.reading
            and prev["reference"] != body.evidence.strip(),
            "new_observation_required",
        )
    values[zone] = dict(value=body.reading, reference=body.evidence.strip())


def confirm(state, book, body):
    d = decide(state, book)
    require(d["status"] != "deviation", "reading_outside_band")
    if body.operation in {"support", "exclude"}:
        require(d["status"] != "missing", "reading_required")
        if d["comparison"]:
            require(
                body.comparison.strip()
                and body.comparison.strip() != body.evidence.strip(),
                "comparison_required",
            )


def visible(conn, eq, principal, runs):
    if principal.role != "operator" or not runs:
        return runs
    c = reflected(conn, "cases")["cases"]
    own = set(
        conn.scalars(
            select(c.c.id).where(c.c.equipment_id == eq, c.c.owner == principal.actor)
        )
    )
    return {k: v for k, v in runs.items() if k in own}


def monitor(conn, eq, runs):
    """Re-evaluate persisted work on read. No status or evidence is written."""
    from backend.agents import adaptive
    from backend.agents.studio import participation

    if not runs:
        return {}
    t = reflected(conn, "cases", "case_context", "corrective_actions")
    c, x, a = [t[k] for k in ("cases", "case_context", "corrective_actions")]
    cases = (
        conn.execute(
            select(c, x.c.recurrence_of, x.c.starts_at, x.c.ends_at)
            .join(x, x.c.case_id == c.c.id)
            .where(c.c.equipment_id == eq)
            .order_by(
                c.c.updated_at.desc() if "updated_at" in c.c else c.c.created_at.desc(),
                c.c.id,
            )
        )
        .mappings()
        .all()
    )
    repeated = {r["recurrence_of"] for r in cases if r["recurrence_of"]}
    result = {}
    for case in cases:
        cid = case["id"]
        if cid not in runs:
            continue
        s = runs[cid]
        book = s["pinned"]
        points = []
        target = None
        status = case["status"]
        note = status
        if not book:
            status = note = "withdrawn"
        elif status == "investigating":
            if case["row_version"] != s["case_version"]:
                status = note = "restart"
            elif not adaptive.baseline_matches(conn, case, s):
                status = note = "changed"
            else:
                status = decide(s, book)["status"]
                note = s.get("reason", status)
        elif status in {"action_recorded", "awaiting_verification", "closed"}:
            action = (
                conn.execute(
                    select(a)
                    .where(a.c.case_id == cid)
                    .order_by(a.c.created_at.desc(), a.c.id.desc())
                    .limit(1)
                )
                .mappings()
                .first()
            )
            options = evidence_candidates(conn, case, action)
            if not options:
                status, note = "wait", "first_report_unavailable"
            else:
                first = options[0]
                target = dict(
                    rate=first["value"],
                    limit=first["threshold"],
                    passed=first["passed"],
                )
                try:
                    ids = participation(conn, case, s, options[0]["report_id"], points)
                    if s["phase"] == "attested" and (
                        ids != s["reports"]
                        or (
                            status != "closed"
                            and s["case_version"] != case["row_version"]
                        )
                    ):
                        status = note = "changed"
                    elif status == "closed":
                        status = note = (
                            "verified" if s["phase"] == "attested" else "changed"
                        )
                    elif status == "action_recorded":
                        status = note = "submit"
                    else:
                        status = note = (
                            "decision" if s["phase"] == "attested" else "review"
                        )
                except RuleError as exc:
                    note = str(exc)
                    status = (
                        "reassess"
                        if note
                        in {
                            "continue_investigation",
                            "above_threshold",
                            "improvement_not_sustained",
                            "other_defect_increased",
                        }
                        else "wait"
                    )
        if cid in repeated and case["status"] == "closed" and status == "verified":
            status = note = "recurrence"
        result[cid] = dict(
            status=status,
            target=target,
            reason=note,
            points=points,
            version=s["version"],
            case_version=case["row_version"],
            case_status=case["status"],
            recurring=cid in repeated or bool(case["recurrence_of"]),
            tag=s["scope"]["tag"],
            action=s["queue"][s["index"]]["id"],
            edition=s["scope"]["edition"],
            starts_at=s["starts_at"],
        )
    return result


def exercise(book, queue):
    """Test actual boundaries for each remaining path at stage, approval and publish."""
    for index, item in enumerate(queue):
        zone = book["actions"][item["id"]]["component"]
        band = limits(book["parameters"][zone][0])
        if not band:
            continue
        state = dict(queue=queue, index=index, phase="review")
        require(decide(state, book)["status"] == "missing", "invalid_training_band")
        lo, hi = band
        for value in {lo, hi, 0, 100}:
            state["readings"] = {zone: dict(value=value)}
            status = decide(state, book)["status"]
            require(
                (status == "deviation") == (value < lo or value > hi),
                "invalid_training_band",
            )
