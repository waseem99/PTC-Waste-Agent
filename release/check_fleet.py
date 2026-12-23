"""Smoke the read-only synthetic API on the exact packaged image before inventory."""
import json
from collections import Counter
from decimal import Decimal
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import urlopen


def read(path, **params):
    url = "http://127.0.0.1:8000/api/v1/" + path
    with urlopen(url + "?" + urlencode(params), timeout=15) as response:
        return json.load(response)


# Worked examples, deliberately independent of the seed and metric service.
# Each entry specifies a run length, production per hour and waste per hour.
HOURS = {
    "DEMO-01": [(6, 94, 5), (6, 94, 4), (4, 93, 4)],
    "DEMO-02": [(6, 113, 4), (2, 113, 3), (8, 112, 3)],
    "DEMO-03": [(14, 125, 7), (2, 125, 6)],
    "DEMO-04": [(12, 150, 4), (4, 150, 3)],
}
# Minutes of unplanned downtime, D-A observations, D-B observations, first tag count.
EXPECTED = {"DEMO-01": (10, 64, 63, 50), "DEMO-02": (30, 96, 95, 34),
            "DEMO-03": (45, 128, 127, 90), "DEMO-04": (60, 160, 159, 40)}
START = datetime(2020, 1, 1, tzinfo=timezone.utc)


def percent(n, d):
    return (Decimal(n) * 100 / d).quantize(Decimal("0.000001"))


def reconcile(key, k, q, reviews, cases, limit):
    """Recompute the expected series, including the link from each breach to its case."""
    def require(condition, field):
        if not condition:
            raise ValueError(f"{key}: inconsistent {field}")

    def index_by_start(rows):
        return {datetime.fromisoformat(r["starts_at"]): r for r in rows}

    reports = index_by_start(k["reports"])
    decisions = index_by_start(reviews["items"])
    linked = {c["id"]: c for c in cases["items"]}
    expected = [(p, w) for count, p, w in HOURS[key] for _ in range(count)]
    for h, (p, w) in enumerate(expected):
        a = START + timedelta(hours=h)
        b = a + timedelta(hours=1)
        require(a in reports and a in decisions, f"hour {h} coverage")
        r, d = reports[a], decisions[a]
        rate = percent(w, p)
        require(datetime.fromisoformat(r["ends_at"]) == b and (r["production"], r["waste"]) == (p,w)
                and Decimal(r["computed_rate"]) == Decimal(r["reported_rate"]) == rate, f"hour {h} rate")
        breach = 100*w > Decimal(str(limit))*p
        require(datetime.fromisoformat(d["ends_at"]) == b and d["metric"] == "waste_percent"
                and (d["numerator"], d["denominator"]) == (w,p) and Decimal(d["value"]) == rate
                and d["status"] == ("breach" if breach else "within_target")
                and d["report_ids"] == [r["report_id"]] and d["source_ids"] == [r["source_id"]],
                f"hour {h} evaluation")
        case = linked.get(d["case_id"])
        if breach:
            require(case and case["starts_at"] == r["starts_at"] and case["ends_at"] == r["ends_at"]
                    and case["equipment_id"] == key, f"hour {h} case")
        else:
            require(d["case_id"] is None, f"hour {h} unexpected case")
    production, waste = sum(p for p,w in expected), sum(w for p,w in expected)
    require(Decimal(k["waste_percent"]) == percent(waste, production), "weighted rate")
    minutes, qa, qb, tags = EXPECTED[key]
    require(len(k["pareto"]) == 2, "tag coverage")
    for row, code, count, cumulative in zip(k["pareto"], ["D-A","D-B"], [tags,20], [tags,waste]):
        require(row["defect_id"] == code and row["quantity"] == count
                and Decimal(row["share_of_tag_counts"]) == percent(count, waste)
                and Decimal(row["cumulative_share"]) == percent(cumulative, waste)
                and Decimal(row["tagged_count_per_production_percent"]) == percent(count, production), "tag ratios")
    quality = q["quality"]
    require(quality["defect_quantities"] == {"D-A":qa,"D-B":qb}
            and quality["compliance_percent"] is None, "quality totals or missing schedule")
    # Repeating 12-quarter sequence across three hours, independent of the report tags.
    pattern = (0,1,2,0, 1,2,0,1, 2,0,1,2)
    for i, slot in enumerate(quality["intervals"]):
        require(datetime.fromisoformat(slot["start"]) == START + timedelta(minutes=i*15)
                and slot["defects"] == {("D-A","D-B")[i%2]: int(key[-1]) + pattern[i%12]}, f"quarter {i}")
    m = q["machine"]
    require(m["failure_events"] == 1 and m["failure_hours"] == round(minutes/60,6)
            and m["planned_stop_hours"] == 0 and m["operating_hours"] == m["mtbf_hours"] == round(16-minutes/60,6),
            "operating time and MTBF")
    if minutes == 10:
        windows = m["stop_windows"]
        require(windows["overall"]["stops"] == 1 and windows["overall"]["unplanned_stop_seconds"] == 600
                and [(i, h["stops"], h["unplanned_stop_seconds"], h["mtbf_hours"])
                     for i, h in enumerate(windows["hours"]) if h["stops"]]
                == [(10,1,300,0.916667),(11,1,300,0.916667)], "cross-hour stop count and downtime")


def check():
    workspace = read("workspace")
    if workspace["mode"] != "synthetic" or workspace["write_enabled"] is not False:
        raise ValueError("Expected read-only synthetic mode")
    expected = {"DEMO-01": (1500, 70), "DEMO-02": (1800, 54),
                "DEMO-03": (2000, 110), "DEMO-04": (2400, 60)}
    if [m["id"] for m in read("equipment")] != list(expected):
        raise ValueError("Unexpected synthetic equipment")
    scenarios = {"DEMO-01": (5, 6), "DEMO-02": (3, 6), "DEMO-03": (5, 14), "DEMO-04": (2.5, 12)}
    evidence = {}
    for key, totals in expected.items():
        params = dict(equipment_id=key, start="2020-01-01T00:00:00Z", end="2020-01-01T16:00:00Z")
        k = read("kpis", **params)
        q = read("quality", quarter_hours=True, **params)
        slots = q["quality"]["intervals"]
        counts = Counter()
        for slot in slots:
            if slot["defects"] is None:
                raise ValueError("Missing synthetic quarter for " + key)
            counts.update(slot["defects"])
        limit, breaches = scenarios[key]
        reviews = read("evaluations", **params)
        cases = read("cases", equipment_id=key)
        alerts = {r["case_id"] for r in reviews["items"] if r["status"] == "breach"}
        if not (len(slots) == len({s["start"] for s in slots}) == 64
                and dict(counts) == q["quality"]["defect_quantities"]
                and reviews["total"] == len(reviews["items"]) == 16
                and all(float(r["threshold"]) == limit for r in reviews["items"])
                and sum(r["status"] == "within_target" for r in reviews["items"]) == 16 - breaches
                and len(alerts) == cases["total"] == breaches
                and alerts == {c["id"] for c in cases["items"] if c["equipment_id"] == key}):
            raise ValueError("Inconsistent synthetic investigations for " + key)
        if not (k["equipment_id"] == q["equipment_id"] == key and k["complete"]
                and (k["production"], k["waste"]) == totals and len(k["reports"]) == 16
                and q["quality"]["observations"] == 64 and q["machine"]["coverage_complete"]):
            raise ValueError("Incomplete synthetic data for " + key)
        reconcile(key, k, q, reviews, cases, limit)
        evidence[key] = dict(hourly_rates_checked=16, tag_totals=[row["quantity"] for row in k["pareto"]],
                             quality_counts=q["quality"]["defect_quantities"], production=k["production"], waste=k["waste"], percent=k["waste_percent"],
                             reports=len(k["reports"]), observations=q["quality"]["observations"],
                             quarter_hours=len(slots), sample_limit_percent=limit, breaches=breaches,
                             mtbf_hours=q["machine"]["mtbf_hours"])
    return evidence


if __name__ == "__main__":
    print(json.dumps(check(), indent=2))
