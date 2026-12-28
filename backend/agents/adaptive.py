"""Read-only reasoning over one synthetic line and its visible investigations."""

from collections import defaultdict
from datetime import timedelta
from sqlalchemy import select
from backend.ingestion.runtime import active_facts
from backend.intelligence.common import reflected
from backend.intelligence.kpis import summarize

H = timedelta(hours=1)


def signal(rows):
    """Compare consecutive full hours. Keep exact ratios until display."""
    if len(rows) != 16 or len({r["id"] for r in rows}) != 16:
        return None
    start = rows[0]["starts_at"]
    if start.minute or start.second or start.microsecond:
        return None
    for i, r in enumerate(rows):
        if (
            not r["id"]
            or not r["source_id"]
            or r["starts_at"] != start + i * H
            or r["ends_at"] != start + (i + 1) * H
            or not r["production"]
            or not 0 <= r["waste"] <= r["production"]
        ):
            return None

    def totals(group):
        return {k: sum(r[k] for r in group) for k in ("waste", "production")}

    a, b = totals(rows[:8]), totals(rows[8:])
    diff = b["waste"] * a["production"] - a["waste"] * b["production"]
    return dict(
        end=rows[-1]["ends_at"].isoformat() + "Z",
        previous=a,
        current=b,
        direction="rising" if diff > 0 else "falling" if diff < 0 else "steady",
        reports=[dict(id=r["id"], source=r["source_id"]) for r in rows],
    )


def latest(conn, eq):
    tables = reflected(conn, "waste_reports", "source_heads")
    w = tables["waste_reports"]
    newest = (
        conn.execute(
            active_facts(tables, "waste")
            .where(w.c.equipment_id == eq)
            .order_by(w.c.ends_at.desc())
            .limit(1)
        )
        .mappings()
        .first()
    )
    if not newest:
        return None
    end = newest["ends_at"]
    data = summarize(conn, eq, end - 16 * H, end)
    if not data["complete"] or "latest_source_rejected" in data["warnings"]:
        return None
    return signal(data["raw_reports"])


def learn(runs, pulse):
    """Match equipment (caller), edition, SKU, channel, tag and action. Leave self out."""
    buckets = defaultdict(lambda: defaultdict(list))

    def key(cid):
        scope = runs[cid]["scope"]
        return tuple(scope[k] for k in ("edition", "sku", "channel", "tag"))

    for cid, p in pulse.items():
        status = p["status"]
        if status in {"verified", "recurrence", "reassess"}:
            retained = status == "verified" and not p["recurring"]
            if retained and "quality_check" in p:
                quality = p["quality_check"]["status"]
                if quality not in {"lower", "increased"}:
                    continue
                retained = quality == "lower"
            buckets[key(cid)][p["action"]].append((p["starts_at"], cid, retained))
    result = {}
    for cid in pulse:
        comparisons = result[cid] = {}
        for action, records in buckets[key(cid)].items():
            matches = sorted((r for r in records if r[1] != cid), reverse=True)
            if matches:
                reviewed = sum(r[2] for r in matches)
                flagged = len(matches) - reviewed
                comparisons[action] = dict(
                    reviewed=reviewed,
                    flagged=flagged,
                    examples=[r[1] for r in matches[:3]],
                    review_library=flagged >= 2,
                )
    return result


def branches(run, p, comparisons):
    """Decide what to check next. Never advance the stored procedure from a suggestion."""
    remaining = run["queue"][run["index"] :]
    active = remaining[0]
    other = remaining[1] if len(remaining) > 1 else None
    basis = "only"
    if other:
        basis = (
            "signals"
            if len(active["reasons"]) > len(other["reasons"])
            else "outcomes"
            if active["prior"] > other["prior"]
            else "order"
        )
    status = p["status"]
    if status == "review" and p["case_status"] == "investigating":
        if comparisons.get(active["id"], {}).get("review_library"):
            status = "review_library"
        else:
            status = "check"
    return dict(
        step=status,
        basis=basis,
        otherwise=other["id"] if other and status == "check" else None,
        comparisons=comparisons,
    )


def baseline_matches(conn, case, state):
    """A replacement report must never inherit the original observation."""
    window = case
    if "starts_at" not in case:
        context = reflected(conn, "case_context")["case_context"]
        window = (
            conn.execute(select(context).where(context.c.case_id == case["id"]))
            .mappings()
            .first()
        )
    if (
        not state.get("baseline")
        or not window
        or not window["starts_at"]
        or not window["ends_at"]
    ):
        return False
    data = summarize(conn, case["equipment_id"], window["starts_at"], window["ends_at"])
    return (
        data["complete"]
        and data["tags_complete"]
        and data["valid_counts"]
        and not data["zero_window"]
        and "latest_source_rejected" not in data["warnings"]
        and data["report_ids"] == state["baseline"]
    )


def pending(conn, eq, principal):
    """Include visible open cases that have no technical session yet."""
    tables = reflected(conn, "cases", "case_context")
    c, x = tables["cases"], tables["case_context"]
    stmt = (
        select(c.c.id, x.c.recurrence_of)
        .join(x, x.c.case_id == c.c.id)
        .where(c.c.equipment_id == eq, c.c.status != "closed")
    )
    if principal.role == "operator":
        stmt = stmt.where(c.c.owner == principal.actor)
    rows = conn.execute(stmt.order_by(c.c.created_at, c.c.id)).all()
    return dict(
        count=len(rows),
        recurring=sum(bool(r.recurrence_of) for r in rows),
        oldest=rows[0].id if rows else None,
    )
