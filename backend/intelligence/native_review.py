"""Read-only native staging analytics. Deliberately never opens the operational engine."""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime
import json
from pathlib import Path
import sqlite3
import sys

from backend.ingestion.native_review import active, as_percent, fraction, ReviewError, RATE_VERSION, REVIEW_DATABASE_ID


def preview(conn):
    """One row per observed machine and production day; no mixing machine units."""
    days = {}
    tags = defaultdict(list)
    for tag in active(conn,"waste_tags"):
        tags[tag["report_id"]].append(tag)
    for r in active(conn,"waste_reports"):
        key = (r["equipment"],r["source_day"])
        if key in days:
            raise ReviewError("duplicate_waste_machine_day")
        entries = sorted(tags[r["id"]],key=lambda x:(-x["quantity"],x["tag"],x["module"]))
        cumulative = 0
        pareto=[]
        for tag in entries:
            cumulative += tag["quantity"]
            pareto.append(dict(tag_id=tag["id"],label=tag["tag"],module=tag["module"],quantity=tag["quantity"],
                share_percent=as_percent(fraction(tag["quantity"],r["partial_waste"])),
                cumulative_percent=as_percent(fraction(cumulative,r["partial_waste"])),
                rejection_rate_percent=tag["rate_percent"]))
        days[key]=dict(equipment=key[0],production_day=key[1],start=r["start"],end=r["end"],
            waste=dict(report_id=r["id"],production=r["production"],waste=r["waste"],partial_waste=r["partial_waste"],
                unit=r["unit"],waste_denominator=r["waste_denominator"],partial_denominator=r["partial_denominator"],
                waste_percent=r["waste_percent"],partial_percent=r["partial_percent"],pareto=pareto,
                partial_exceeds_waste=r["partial_waste"]>r["waste"]),machine=None)
    states=defaultdict(list)
    for r in active(conn,"machine_intervals"):
        states[(r["equipment"],r["source_day"])].append(r)
    for key,rows in states.items():
        rows.sort(key=lambda r:r["start"])
        start,end=rows[0]["window_start"],rows[0]["window_end"]
        if any((r["window_start"],r["window_end"])!=(start,end) for r in rows):
            raise ReviewError("state_day_window_conflict")
        day=days.setdefault(key,dict(equipment=key[0],production_day=key[1],start=start,end=end,waste=None,machine=None))
        expected_seconds=int((datetime.fromisoformat(day["end"])-datetime.fromisoformat(day["start"])).total_seconds())
        cursor=day["start"]
        seconds=defaultdict(int)
        shifts=defaultdict(lambda:defaultdict(int))
        flags=0
        complete=(start,end)==(day["start"],day["end"])
        for r in rows:
            complete=complete and r["start"]==cursor and r["classification"]!="UNKNOWN"
            cursor=r["end"]
            seconds[r["classification"]]+=r["duration_seconds"]
            # Split elapsed time at explicit local shift boundaries; event flags
            # are attached to the recorded start only, not duplicated per slice.
            for shift, duration in r["shift_slices"].items():
                shifts[str(shift)][r["classification"]+"_seconds"]+=duration
            shifts[str(r["shift"])]["interval_starts"]+=1
            shifts[str(r["shift"])]["process_failure_flags"]+=int(r["process_failure_flag"])
            flags+=int(r["process_failure_flag"])
        complete=complete and cursor==day["end"] and sum(seconds.values())==expected_seconds
        day["machine"]=dict(coverage_complete=complete,interval_count=len(rows),
            covered_seconds=sum(seconds.values()),running_seconds=seconds["RUN"] if complete else None,
            planned_stop_seconds=seconds["PLANNED"] if complete else None,
            unplanned_stop_seconds=seconds["UNPLANNED"] if complete else None,
            process_failure_flagged_intervals=flags,mtbf_hours=None,
            mtbf_reason="failure_event_rule_unapproved",shifts=dict(shifts) if complete else None,
            shift_duration_status="reconciled" if complete else "coverage_unverified")
    return dict(mode="offline-review",metric_definition=RATE_VERSION,quality_events=None,
        days=[days[key] for key in sorted(days)],cross_machine_totals=None,
        note="Counts and source-defined rates only; no target alerts, predictive claims or troubleshooting actions.")


def read_preview(database):
    if not database.is_file():
        raise ReviewError("review_database_missing")
    with sqlite3.connect(database.resolve().as_uri()+"?mode=ro",uri=True) as conn:
        conn.execute("PRAGMA query_only=ON")
        if conn.execute("PRAGMA application_id").fetchone()[0]!=REVIEW_DATABASE_ID:
            raise ReviewError("not_review_database")
        conn.execute("BEGIN")
        return preview(conn)


def main(argv=None):
    parser=argparse.ArgumentParser(description="Create private, read-only native staging projection")
    parser.add_argument("--database",required=True,type=Path)
    parser.add_argument("--output",required=True,type=Path)
    args=parser.parse_args(argv)
    try:
        database=args.database.resolve()
        output=args.output.resolve()
        if output==database or not output.is_relative_to(database.parent) or output.exists():
            raise ReviewError("output_must_be_new_and_private")
        result=read_preview(database)
        with output.open("x",encoding="utf-8") as f:
            json.dump(result,f,ensure_ascii=True,indent=2,sort_keys=True)
        output.chmod(0o600)
        print(json.dumps(dict(status="generated",machine_days=len(result["days"]),
            matched=sum(x["waste"] is not None and x["machine"] is not None for x in result["days"]),
            production_import=False)))
        return 0
    except (ReviewError,sqlite3.Error,ValueError,OSError):
        print('{"status":"blocked"}',file=sys.stderr)
        return 2


if __name__=="__main__":
    raise SystemExit(main())
