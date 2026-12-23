"""Offline comparison of mapped reports against independent per-machine totals."""
import argparse
import hashlib
import json
from pathlib import Path

from backend.ingestion.interval_review import label, require
from backend.ingestion.mixed_feed_review import build_review, source_rows
from backend.ingestion.partial_scope import PartialScope, exact_count, interval_time

LIMIT = 16 * 1024 * 1024


def example():
    def stamp(minutes):
        return f"2020-01-01T{minutes//60:02d}:{minutes%60:02d}:00Z"

    def row(i, duration, **fields):
        return dict(revision=1, previous_revision=None, record=dict(
            equipment_id="DEMO-01", source_id="sample", start=stamp(i), end=stamp(i+duration), **fields))

    period = dict(start=stamp(0), end=stamp(60))
    waste = dict(**period, unit="pieces", count_mode="incremental", timestamp_position="range",
                 rows=[row(0, 60, good=96, partial=4, tags={"example":4})])
    quality = dict(**period, batches=[row(i, 15, events=[] if i else [
        dict(event_id="one", observed_at=stamp(1), defect_code="sample", count=2)])
        for i in range(0,60,15)])
    return dict(unit="pieces", controls=[dict(equipment_id="DEMO-01", good=96, partial=4, quality=2)],
                feed=dict(version="mixed-source-review-v1", waste=waste, quality=quality))


def reconcile(document):
    require(isinstance(document,dict) and set(document)=={"feed","controls","unit"}, "invalid_document")
    feed, controls = document["feed"], document["controls"]
    require(isinstance(controls,list) and 1<=len(controls)<=64, "expected_controls")
    ids = set()
    for row in controls:
        require(isinstance(row,dict) and set(row)=={"equipment_id","good","partial","quality"}, "invalid_control")
        eq = label(row["equipment_id"],64)
        require(eq not in ids, "duplicate_control")
        ids.add(eq)
    review = build_review(feed, PartialScope(frozenset(ids),scope_mode="scale-review"), confirmed_waste=True)
    require(any(review.values()), "missing_sources")
    require(document["unit"] == (review["waste"]["unit"] if review["waste"] else None), "wrong_unit")
    report = dict(matched=True, production_eligible=False, machines=[], duplicates={}, corrections={}, windows={})
    for kind, data in review.items():
        if data is None:
            continue
        for metric in ("duplicates","corrections"):
            report[metric][kind] = data["revision_review"][metric]
        report["windows"][kind] = [data["start"],data["end"]]
    for index, row in enumerate(controls,1):
        machine = {"control_row":index}
        for kind, fields in (("waste",("good","partial")),("quality",("quality",))):
            data = review[kind]
            if data is None:
                require(all(row[f] is None for f in fields), "missing_control_source")
                continue
            target = [exact_count(row[f]) for f in fields]
            start, end = map(interval_time,report["windows"][kind])
            selected = source_rows(data,row["equipment_id"],start,end,kind=kind)
            totals = selected["totals"] or {}
            if kind == "waste":
                actual = [totals.get("good"),totals.get("partial")]
                result = dict(good=actual[0],partial=actual[1],partial_rate=totals.get("partial_rate"))
            else:
                actual = [totals.get("defect_count")]
                result = dict(count=actual[0])
            result.update(matched=selected["complete"] and actual==target,
                          expected_intervals=selected["expected_intervals"],
                          received_intervals=selected["available_intervals"])
            machine[kind] = result
            report["matched"] &= result["matched"]
        report["machines"].append(machine)
    return report


def unique_object(pairs):
    obj = dict(pairs)
    require(len(obj)==len(pairs), "duplicate_key")
    return obj


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, nargs="?")
    parser.add_argument("--sha256")
    parser.add_argument("--example",action="store_true")
    args = parser.parse_args(argv)
    if args.example and args.input is None and args.sha256 is None:
        print(json.dumps(example(), indent=2))
        return 0
    try:
        require(not args.example and args.input and not args.input.is_symlink() and args.input.is_file(), "invalid_file")
        with args.input.open("rb") as stream:
            raw = stream.read(LIMIT+1)
        require(len(raw)<=LIMIT and hashlib.sha256(raw).hexdigest()==args.sha256, "invalid_input")
        report = reconcile(json.loads(raw.decode("utf-8"),object_pairs_hook=unique_object))
    except (OSError, ValueError, TypeError, KeyError, ArithmeticError, RecursionError):
        print(json.dumps(dict(matched=False,production_eligible=False,error="check_digest_or_input_contract")))
        return 2
    print(json.dumps(dict(report, sha256=args.sha256),indent=2))
    return 0 if report["matched"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
