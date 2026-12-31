"""Local synthetic rule configuration and evaluation, not a production scheduler."""
import argparse
from datetime import datetime, timedelta
from decimal import Decimal
import json
from backend.db import build_engine
from backend.intelligence.cases import Principal
from backend.intelligence.kpis import waste_kpis
from backend.intelligence.targets import review_sample, publish_target, evaluate_window, scan_report_windows

def date(value):
    return datetime.fromisoformat(value.replace("Z","+00:00"))

def main():
    parser = argparse.ArgumentParser(description="Synthetic intelligence CLI; local demo only")
    parser.add_argument("--equipment", required=True)
    sub = parser.add_subparsers(dest="operation", required=True)
    publish = sub.add_parser("publish-target")
    publish.add_argument("--metric", choices=["waste_percent","defect_tag_percent","stop_count","quality_defect_percent"], required=True)
    publish.add_argument("--threshold", type=Decimal, required=True)
    publish.add_argument("--from", dest="effective_from", type=date, required=True)
    publish.add_argument("--to", dest="effective_to", type=date)
    publish.add_argument("--defect")
    publish.add_argument("--critical", type=Decimal)
    sample = sub.add_parser("review-sample")
    sample.add_argument("--inspected",type=int,required=True)
    sample.add_argument("--affected",type=int,required=True)
    kpi = sub.add_parser("kpis")
    evaluate = sub.add_parser("evaluate")
    scan = sub.add_parser("scan")
    for p in (kpi,evaluate,sample):
        p.add_argument("--start", type=date, required=True)
        p.add_argument("--end", type=date, required=True)
    for p in (evaluate,scan):
        p.add_argument("--as-of", type=date, required=True)
        p.add_argument("--max-age-hours", type=int, required=True)
    args = parser.parse_args()
    principal = Principal("synthetic-cli","manager",frozenset({args.equipment}))
    engine = build_engine()
    try:
        if args.operation == "publish-target":
            result = {"target_id": publish_target(engine,principal,args.equipment,args.metric,args.threshold,
                args.effective_from,args.effective_to,args.defect,critical=args.critical)}
        elif args.operation=="review-sample":
            result={"sample_id":review_sample(engine,principal,args.equipment,args.start,args.end,args.inspected,args.affected)}
        elif args.operation == "kpis":
            result = waste_kpis(engine,args.equipment,args.start,args.end)
        elif args.operation == "evaluate":
            result = evaluate_window(engine,principal,args.equipment,args.start,args.end,
                as_of=args.as_of,max_age=timedelta(hours=args.max_age_hours))
        else:
            result = scan_report_windows(engine,principal,args.equipment,as_of=args.as_of,
                max_age=timedelta(hours=args.max_age_hours))
        print(json.dumps(result,default=str,indent=2))
    finally:
        engine.dispose()

if __name__ == "__main__":
    main()
