"""Exact-window aggregation; tag counts are not unique rejected units."""
from collections import defaultdict
from decimal import Decimal
from sqlalchemy import select
from backend.ingestion.runtime import active_facts, source_is_rejected
from backend.intelligence.common import reflected, guard, window, pct, rounded, DEFINITION, RuleError, begin_read

def load_reports(conn, equipment_id, start, end, *, tables=None):
    t = tables if tables is not None else reflected(conn, "waste_reports", "source_heads", "source_versions", "waste_tags")
    w = t["waste_reports"]
    reports = [dict(x) for x in conn.execute(active_facts(t, "waste").where(
        w.c.equipment_id == equipment_id, w.c.starts_at < end, w.c.ends_at > start
    ).order_by(w.c.starts_at, w.c.ends_at)).mappings()]
    # Do not prorate partial reports. Tag availability is explicit.
    by_report=defaultdict(dict)
    tag=t["waste_tags"]
    ids=[r["id"] for r in reports]
    # Bounded IN batches are portable across SQLite and SQL Server parameter limits.
    for i in range(0,len(ids),500):
        for rid,defect,quantity in conn.execute(select(tag.c.report_id,tag.c.defect_id,tag.c.quantity).where(tag.c.report_id.in_(ids[i:i+500]))):
            by_report[rid][defect]=quantity
    for row in reports:
        row["tags"]=dict(by_report[row["id"]])
    return reports

def summarize(conn, equipment_id, start, end):
    if end <= start:
        raise RuleError("invalid_window")
    t = reflected(conn, "waste_reports", "source_heads", "source_versions", "waste_tags", "ingestion_attempts", "ingestion_runs")
    reports = load_reports(conn, equipment_id, start, end, tables=t)
    source_ids = sorted({r["source_id"] for r in reports})
    rejected = {sid for sid in source_ids if source_is_rejected(conn, sid, tables=t)}
    included = [r for r in reports if r["starts_at"] >= start and r["ends_at"] <= end]
    cursor = start
    complete = bool(included) and len(included) == len(reports)
    for r in included:
        if r["starts_at"] != cursor:
            complete = False
        cursor = r["ends_at"]
    complete = complete and cursor == end
    production = sum(r["production"] for r in included) if included else None
    waste = sum(r["waste"] for r in included) if included else None
    valid_counts = bool(included) and all(r["waste"] <= r["production"] for r in included)
    zero_window = any(r["production"] == 0 for r in included)
    warnings = []
    if rejected:
        warnings.append("latest_source_rejected")
    if not complete:
        warnings.append("incomplete_window")
    if zero_window:
        warnings.append("zero_denominator_report")
    if included and not valid_counts:
        warnings.append("waste_exceeds_production")
    tags_complete = complete and all(r["tags_available"] for r in included)
    if not tags_complete:
        warnings.append("tags_incomplete")
    tags = defaultdict(int)
    details = []
    for r in included:
        computed = pct(r["waste"], r["production"]) if r["waste"] <= r["production"] and r["source_id"] not in rejected else None
        reported = r["reported_rate"]
        tag_total = sum(r["tags"].values()) if r["tags_available"] else None
        difference = None if computed is None or reported is None else rounded(reported - computed)
        if difference is not None and abs(difference) > Decimal("0.01"):
            warnings.append("reported_rate_difference")
        if tag_total is not None and tag_total != r["waste"]:
            warnings.append("tag_total_difference")
        if r["tags_available"]:
            for defect, quantity in r["tags"].items():
                tags[defect] += quantity
        details.append(dict(report_id=r["id"], source_id=r["source_id"], starts_at=r["starts_at"],
            ends_at=r["ends_at"], production=r["production"], waste=r["waste"],
            reported_rate=reported, computed_rate=rounded(computed), reported_minus_computed=difference,
            tag_total=tag_total, tag_minus_waste=None if tag_total is None else tag_total-r["waste"],
            tags_available=r["tags_available"]))
    value = pct(waste, production) if complete and valid_counts and not rejected else None
    pareto = None
    if tags_complete and not rejected:
        total = sum(tags.values())
        cumulative = 0
        pareto = []
        for defect, quantity in sorted(tags.items(), key=lambda x: (-x[1], x[0])):
            cumulative += quantity
            pareto.append(dict(defect_id=defect, quantity=quantity,
                share_of_tag_counts=rounded(pct(quantity,total)),
                cumulative_share=rounded(pct(cumulative,total)),
                tagged_count_per_production_percent=rounded(pct(quantity,production))))
    return dict(definition=DEFINITION, equipment_id=equipment_id, starts_at=start, ends_at=end,
        complete=complete, valid_counts=valid_counts, zero_window=zero_window,
        production=production, waste=waste, waste_percent=rounded(value),
        tags_complete=tags_complete, pareto=pareto, warnings=sorted(set(warnings)),
        reports=details, source_ids=source_ids,
        report_ids=sorted(r["id"] for r in reports), raw_reports=included)

def waste_kpis(engine, equipment_id, start, end):
    guard(engine)
    a,b = window(start,end)
    with engine.connect() as conn:
        # Read a consistent snapshot of active revisions, including their tags.
        begin_read(conn)
        try:
            result = summarize(conn,equipment_id,a,b)
            result.pop("raw_reports")
            return result
        finally:
            conn.rollback()
