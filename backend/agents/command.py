"""Read-only coordination across current shift evidence and saved investigations."""

from datetime import datetime, timedelta

from sqlalchemy import select

from backend.agents import (
    conversation,
    decisions,
    inquiry,
    investigation,
    lab,
    studio,
    team,
)
from backend.intelligence.common import reflected, timestamp


def overdue(at, now):
    return now - at >= timedelta(hours=1)


def reviewed(conn, eq, principal, tab, books, scope=None):
    runs = investigation.visible(conn, eq, principal, studio.latest_runs(conn, tab, eq))
    if scope is not None:
        runs = {cid: r for cid, r in runs.items() if r["scope"] == scope}
    for r in runs.values():
        _, r["pinned"] = studio.active(books, eq, r["scope"]["edition"])
    pulse = investigation.monitor(conn, eq, runs)
    team.quality_outcomes(conn, eq, runs, pulse)
    return runs, pulse


def prior(conn, eq, principal, tab, books, scope, outcomes):
    """Only use reviewed outcomes that still agree with both feeds."""
    runs, pulse = reviewed(conn, eq, principal, tab, books, scope)
    return credits(conn, runs, pulse, scope, outcomes)


def credits(conn, runs, pulse, scope, outcomes):
    if not runs:
        return {}
    valid = {
        k: r
        for k, r in runs.items()
        if k in pulse
        and pulse[k]["status"] == "verified"
        and pulse[k].get("quality_check", {}).get("status") == "lower"
        and not pulse[k]["recurring"]
        and studio.current_pair(conn, r)
    }
    weights = studio.past(outcomes, valid, scope)
    return {
        a["action"]: weights[a["action"]]
        for group in lab.learning(
            runs, {k: pulse[k] for k in runs if k in pulse}, scope["edition"]
        )
        for a in group["actions"]
        if not a["flag"] and a["action"] in weights
    }


NEXT = {
    "physical": "Confirm the physical sample.",
    "paused": "Resume only when the missing observation is available.",
    "compare": "Compare competing observations before proceeding.",
    "missing": "Obtain the missing sample reading.",
    "supported": "Ask the case owner to record the reviewed action.",
    "submit": "Submit both qualifying reports for independent review.",
    "decision": "Request an independent closure decision.",
    "review": "Check the recorded evidence with the reviewer.",
    "wait": "Wait for two complete, comparable follow-up reports.",
}


def route(p):
    status = p["status"]
    q = p.get("quality_check", {}).get("status")
    if status in {"changed", "withdrawn", "restart", "refer", "deviation", "escalated"}:
        return (
            "escalate",
            "Stop and request supervisor review of the evidence and procedure.",
        )
    if status in {"recurrence", "reassess"} or p["recurring"] or q == "increased":
        return "escalate", p.get(
            "recovery"
        ) or "Reconcile the conflicting or recurring observations with a supervisor."
    if (
        status in {"verified", "submit", "decision", "review"}
        and p["case_status"] != "investigating"
    ):
        if len(p["points"]) != 3 or q != "lower":
            return (
                "hold",
                "Confirm sustained improvement in both waste and inspections with Quality.",
            )
        if status == "verified" and p["case_status"] == "closed":
            return "verified", "Independent review complete. Monitor for recurrence."
        return "verify", NEXT.get(status, "Request independent verification.")
    if status == "wait":
        return "watch", NEXT[status]
    if p["case_status"] == "investigating" and status in NEXT:
        return "resume", NEXT[status]
    return "hold", "Confirm the current case status with the supervisor."


def task(cid, run, p, now):
    p = dict(p, recovery=decisions.recovery(run, p))
    stage, step = route(p)
    trail = run["trail"][-1]
    at = datetime.fromisoformat(trail["time"])
    # A pending observation and a recurrence referral can coexist.
    late = (
        p["case_status"] == "investigating" and p["status"] in NEXT and overdue(at, now)
    )
    item = (run.get("pinned") or {}).get("actions", {}).get(p["action"])
    return dict(
        id=cid,
        followup=conversation.measured(cid, p, stage, step),
        stage=stage,
        step=step,
        late=late,
        closed=p["case_status"] == "closed",
        tag=p["tag"],
        action=p["action"],
        component=item["component"] if item else None,
        start=run.get("starts_at"),
        sku=run["scope"].get("sku"),
        saved=at.isoformat() + "Z",
        last=trail["operation"],
        status=p["status"],
        case_status=p["case_status"],
        version=p["version"],
        reports=[v["report"] for v in p["points"]],
        quality=p.get("quality_check", {}).get("status"),
        channel=run["scope"]["channel"],
        edition=p["edition"],
    )


def backlog(conn, eq, principal, tab, now):
    books = studio.versions(conn, tab, eq, studio.BOOK)
    runs, pulse = reviewed(conn, eq, principal, tab, books)
    tasks = [task(k, runs[k], p, now) for k, p in pulse.items()]
    tables = reflected(conn, "cases", "case_context")
    c, x = tables["cases"], tables["case_context"]
    stmt = (
        select(c.c.id, c.c.status, c.c.row_version, x.c.starts_at, x.c.defect_id)
        .outerjoin(x, x.c.case_id == c.c.id)
        .where(c.c.equipment_id == eq, c.c.status != "closed")
    )
    if principal.role == "operator":
        stmt = stmt.where(c.c.owner == principal.actor)
    for cid, status, version, start, tag in conn.execute(stmt):
        if cid not in pulse:
            tasks.append(
                dict(
                    id=cid,
                    status=status,
                    closed=False,
                    version=version,
                    case_status=status,
                    tag=tag,
                    start=start.isoformat() + "Z" if start else None,
                    stage="escalate" if status == "escalated" else "open",
                    late=False,
                    step="Review the case with a supervisor."
                    if status == "escalated"
                    else "Open the case and confirm its owner and evidence.",
                )
            )
    return tasks, books, runs, pulse


def summarize(line, tasks):
    """Retain simultaneous reasons and prefer action on existing work over duplicates."""
    alerts = []

    def notify(kind, label, key):
        alerts.append(dict(kind=kind, label=label, key=key))

    active = line["state"] != "unknown"
    d = line["decision"] if active else {}
    triggers = d.get("triggers", [])
    if active:
        if line["state"] == "critical":
            notify("critical", "Critical shift waste", line["start"])
        elif "critical_expected" in triggers:
            notify("forecast", "Critical band projected", line["start"])
        if "rise" in triggers:
            notify("rise", "Hourly waste rate rose", line["end"])
        if d["hold"]:
            notify("hold", d["step"], line["start"] + d["hold"])
    else:
        notify("gap", "Complete hourly reports needed", "gap")
    ranks = {
        "escalate": 0,
        "hold": 1,
        "resume": 2,
        "verify": 3,
        "watch": 4,
        "open": 5,
        "verified": 6,
    }
    tasks = sorted(
        tasks,
        key=lambda t: (
            ranks[t["stage"]],
            not t["late"],
            t.get("saved") or t.get("start") or "",
            t["id"],
        ),
    )
    for t in tasks:
        key = f"{t['id']}/{t['version']}/{t['status']}"
        if t["late"]:
            notify(
                "overdue", "Operator response due after one hour · " + t["id"][-7:], key
            )
        if t["stage"] in {"escalate", "verify", "hold"}:
            notify(t["stage"], t["step"] + " · " + t["id"][-7:], key)
    first = next((t for t in tasks if t["stage"] not in {"verified", "open"}), None)
    if first and first["stage"] in {"escalate", "hold"}:
        stage, step = first["stage"], first["step"]
    elif not active or d["hold"]:
        stage, step = "hold", d.get("step", "Request complete hourly reports.")
    elif first:
        stage, step = first["stage"], first["step"]
    elif triggers:
        stage, step = "investigate", d["step"]
    elif tasks and tasks[0]["stage"] == "open":
        stage, step = "open", tasks[0]["step"]
    else:
        stage, step = "monitor", "Watch for the next hourly report."
    return dict(
        stage=stage,
        step=step,
        tasks=tasks,
        alerts=alerts,
        pending=sum(not t["closed"] for t in tasks),
        verified=sum(t["stage"] == "verified" for t in tasks),
        awaiting=sum(t["stage"] in {"verify", "watch", "hold"} for t in tasks),
    )


def priority(lines, work, aligned):
    if not aligned:
        return (
            [],
            "Report cutoffs differ or are incomplete. Check each line separately.",
        )
    for kind, reason in (
        ("escalate", "Reassessment or supervisor review"),
        ("critical", "Critical shift waste"),
        ("overdue", "Operator response due"),
        ("forecast", "Projected critical waste"),
        ("hold", "Evidence needs review"),
        ("verify", "Verification pending"),
    ):
        selected = [
            eq for eq, w in work.items() if any(a["kind"] == kind for a in w["alerts"])
        ]
        if selected:
            subset = {eq: lines[eq] for eq in selected}
            return (
                decisions.priority(subset)
                if kind in {"critical", "forecast"}
                else selected
            ), reason
    active = decisions.priority(lines)
    if active:
        return active, "Shift warning or rising hourly waste"
    pending = [eq for eq, w in work.items() if w["pending"]]
    return (pending, "Open case work") if pending else ([], "Monitoring all lines")


def build(conn, principal, tab, lines, aligned):
    now = timestamp()
    work, inquiries = {}, {}
    for eq, line in lines.items():
        tasks, books, runs, pulse = backlog(conn, eq, principal, tab, now)
        w = work[eq] = summarize(line, tasks)
        edition, book = studio.active(books, eq)
        history = (
            inquiry.experience(conn, eq, edition, runs, pulse, line.get("start"))
            if book and runs
            else {}
        )
        inquiries[eq] = inquiry.prepare(eq, principal.role, line, w, book, history)
    leaders, reason = priority(lines, work, aligned)
    return dict(
        lines=work,
        leaders=leaders,
        reason=reason,
        inquiries=inquiries,
        queue=inquiry.queue(lines, work, aligned),
    )
