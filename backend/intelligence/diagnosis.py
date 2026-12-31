"""Read-only, same-window comparisons for the synthetic operator, never a case command."""

from decimal import Decimal
from sqlalchemy import select
from backend.ingestion.fleet import records
from backend.intelligence.common import digest, pct, reflected, rounded
from backend.intelligence.kpis import summarize

# Use these only for an exact replay of the invented fleet, before any tag policy
# exists on the machine. A missing published target never inherits a demo rule.
REHEARSAL = {
    "D-A": (Decimal("3"), "practice-a1"),
    "D-B": (Decimal("0.75"), "practice-b1"),
}


def compare_tags(counts, production, targets):
    total = sum(counts.values())
    ranked = []
    for tag, quantity in counts.items():
        limit, version = targets.get(tag, (None, None))
        # Rank by exact cross-product within this common production denominator.
        excess = None if limit is None else Decimal(quantity) * 100 - limit * production
        status = "unknown" if excess is None else "above" if excess > 0 else "within"
        row = dict(
            tag=tag,
            quantity=quantity,
            share=rounded(pct(quantity, total)),
            rate=rounded(pct(quantity, production)),
            limit=limit,
            version=version,
            gap=None if excess is None else rounded(excess / production),
            status=status,
        )
        ranked.append(((excess is None, -(excess or 0), -quantity), row))
    ranked.sort(key=lambda item: (item[0], item[1]["tag"]))
    leader = None
    if (
        ranked
        and ranked[0][1]["status"] == "above"
        and all(item[1]["status"] != "unknown" for item in ranked)
        and (len(ranked) == 1 or ranked[0][0] != ranked[1][0])
    ):
        leader = ranked[0][1]["tag"]
    return [item[1] for item in ranked], leader


def diagnose(conn, machine, start, end):
    summary = summarize(conn, machine, start, end)
    raw = summary["raw_reports"]
    result = dict(
        machine=machine,
        production=summary["production"],
        waste=summary["waste"],
        reports=sorted((r["id"], r["source_id"]) for r in raw),
        basis="rejects_per_production",
        mode="synthetic",
        rows=[],
        leader=None,
    )
    if (
        not summary["tags_complete"]
        or not summary["valid_counts"]
        or summary["warnings"]
    ):
        return dict(result, hold="Incomplete or unreconciled reports")
    counts = {r["defect_id"]: r["quantity"] for r in summary["pareto"]}
    if not counts or any(set(r["tags"]) != set(counts) for r in raw):
        return dict(result, hold="Missing defect counts")
    t = reflected(conn, "target_versions")["target_versions"]
    versions = (
        conn.execute(
            select(t).where(
                t.c.equipment_id == machine, t.c.metric == "defect_tag_percent"
            )
        )
        .mappings()
        .all()
    )
    eligible = [
        v
        for v in versions
        if v["effective_from"] <= start
        and (v["effective_to"] is None or v["effective_to"] >= end)
    ]
    targets = {v["defect_id"]: (v["threshold"], v["version"]) for v in eligible}
    if len(eligible) != len(targets):
        return dict(result, hold="Conflicting targets")
    fixture = {r["start"]: r for r in records(machine)["waste"]}
    practice = not versions and all(
        (f := fixture.get(r["starts_at"].isoformat() + "+00:00")) is not None
        and f["end"] == r["ends_at"].isoformat() + "+00:00"
        and all(f[key] == r[key] for key in ("production", "waste", "tags"))
        for r in raw
    )
    rows, leader = compare_tags(
        counts, summary["production"], REHEARSAL if practice else targets
    )
    return dict(
        result,
        rows=rows,
        leader=leader,
        practice=practice,
        revision=digest([machine, result["reports"], rows, start, end]),
    )
