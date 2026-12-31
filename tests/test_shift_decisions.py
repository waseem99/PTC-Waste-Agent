from datetime import datetime, timezone
from decimal import Decimal

from backend.agents import decisions as d
from test_shift_supervisor import api  # noqa: F401

END = datetime(2020, 1, 1, 15, tzinfo=timezone.utc)
POLICY = (2, 8, Decimal("4"), Decimal("5"))


def rows(*counts):
    return [
        dict(id=str(i), p=100, w=v, quality={"D-A": 2}, tags={"D-A": v})
        for i, v in enumerate(counts)
    ]


def test_trigger_and_forecast():
    result = d.assess(rows(0, 0, 5, 6, 7), END, POLICY, None)
    assert result["triggers"] == ["rise", "warning_expected"]
    o = result["outlook"]
    assert o["warning"]["hours"] == 1
    assert o["critical"]["hours"] is None
    assert o["additional"] == 18
    assert [x["saved"] for x in o["scenarios"]] == [3.6, 2.4]
    assert o["samples"] == 2
    assert result["hold"] == "unmapped"


def test_snapshot(api):  # noqa: F811
    response = api.get("/api/v1/studio/team?role=manager").json()
    line = response["lines"]["DEMO-03"]
    assert response["priority"] == ["DEMO-03"]
    assert "critical" in line["decision"]["triggers"]
    assert line["decision"]["candidates"][0]["component"] == "Inspection"
    assert line["decision"]["outlook"]["additional"] == 12.67


def test_precision_with_missing_and_boundary_hours():
    first = d.assess(rows(5), END.replace(hour=11), POLICY, None)
    assert first["outlook"]["critical"]["hours"] == 0
    assert first["outlook"]["additional"] is None
    assert first["previous_hour"] is None
    full = d.assess(rows(*([4] * 8)), END.replace(hour=18), POLICY, None)
    assert full["outlook"]["scenarios"] == []
    assert full["triggers"] == ["warning"]
    assert full["outlook"]["mae"] == 0
    for bad in (None, dict(p=0, w=0), dict(p=100, w=101)):
        assert d.assess([*rows(3, 4, 5, 6), bad], END, POLICY, None) is None
    assert d.assess(rows(1, 2, 3, 4), END, POLICY, None) is None
    assert d.assess(rows(1, 2, 3, 4, 5), END.replace(minute=1), POLICY, None) is None
    boundary = rows(4, 4, 4)
    boundary[-1]["p"] = 101
    o = d.outlook(boundary, END, 3, Decimal("3.98672"), Decimal("5"))
    assert o["warning"]["hours"] is None


def test_crossing_after_midnight_and_chronological_error():
    points = rows(0, 0, 5, 6, 7)
    o = d.outlook(points, END.replace(hour=23), 3, 4, 5)
    assert o["warning"]["at"].startswith("2020-01-02T00:00")
    one = d.outlook(rows(1, 1, 1, 9), END, 2, 4, 5)
    assert one["samples"] == 1 and one["mae"] == one["flat_mae"] == 2
    weak = d.outlook(rows(9, 1, 1, 1, 3), END, 1, 4, 5)
    assert weak["mae"] > weak["flat_mae"] and weak["caution"]
    assert weak["scenarios"][1]["saved"] == 0


def test_challenge_no_convergence_and_missing_observations():
    points = rows(3, 4, 6, 7, 8)
    points[-1]["quality"] = {"D-B": 21}
    result = d.assess(points, END, POLICY, None)
    assert result["hold"] == "disagreement" and not result["candidates"]
    assert result["waste_leaders"] == ["D-A"] and result["quality_leaders"] == ["D-B"]
    assert result["outlook"]["alternatives"] == []
    points[-1]["quality"] = None
    assert d.reconcile(points, None)["hold"] == "incomplete"
    points[-1]["tags"] = None
    assert d.reconcile(points, None)["missing"] == ["tags", "quality"]
    points = rows(0, 2)
    points[1]["quality"] = {}
    assert d.reconcile(points, None)["hold"] == "disagreement"
    assert d.reconcile(rows(0), None)["hold"] == "no_signal"


def test_dynamic_priority_and_independent_alternatives():
    def line(*values):
        return dict(
            decision=d.assess(rows(*values), END, POLICY, None),
            production=500,
            waste=sum(values),
        )

    future = line(0, 0, 7, 7, 8)
    active = line(5, 5, 5, 5, 5)
    stable = line(4, 4, 4, 4, 4)
    rising = line(1, 1, 1, 1, 2)
    assert future["decision"]["triggers"] == ["rise", "critical_expected"]
    assert d.priority(dict(a=future, b=active)) == ["b"]
    assert d.priority(dict(a=future, b=stable, c=future)) == ["a", "c"]
    assert d.priority(dict(a=stable, b=rising)) == ["a"]
    assert d.priority(dict(a=rising, b=line(2, 2, 2, 2, 2))) == ["a"]
    assert d.priority(dict(a=line(1, 1, 1, 1, 1))) == []
    pair = rows(5, 5, 5)
    for row in pair:
        row["tags"] = {"A": 4, "B": 4}
    candidates = [dict(tag=t) for t in ("A", "B", "A", "C")]
    scenarios = d.alternatives(candidates, pair, 2)
    assert [r["saved"] for r in scenarios] == [1.6, 1.6]
    assert [r["rate"] for r in scenarios] == [4.68, 4.68]
    pair[-1]["tags"]["A"] = 6
    assert [r["tag"] for r in d.alternatives(candidates, pair, 2)] == ["B"]


def test_failed_intervention_next_step():
    run = dict(
        index=0,
        queue=[dict(id="a"), dict(id="b")],
        pinned={"actions": {"b": dict(component="Output", inspection="Compare IDs.")}},
    )
    p = dict(status="reassess", reason="above_threshold", recurring=False)
    assert "Output" in d.recovery(run, p)
    assert "supervisor" in d.recovery({**run, "index": 1}, p)
    assert "Quality" in d.recovery(run, {**p, "quality_check": {"status": "increased"}})
    assert "structured" in d.recovery(run, {**p, "recurring": True})
    for s in ("changed", "withdrawn", "restart", "wait", "verified", "deviation"):
        assert d.recovery(run, {**p, "status": s}) is None
