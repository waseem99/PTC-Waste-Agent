import pytest

from backend.agents import open_shift as shift
from test_shift_supervisor import api  # noqa: F401

URL = "/api/v1/studio/open-shift"


def test_reproducible():
    result = shift.play(42, "0000000")
    assert result == shift.play(42, "0000000")
    assert result["hour"] == 8 and len(result["hours"]) == 8
    earlier = shift.play(42, "00")
    assert earlier["hours"][:2] == result["hours"][:2]
    assert earlier["hours"][2]["observed"] == result["hours"][2]["observed"]
    assert result["hours"] != shift.play(43, "0000000")["hours"]


def test_api(api):  # noqa: F811
    for params in (
        {"seed": 0},
        {"seed": 1000000},
        {"seed": 1, "choices": "12345678"},
        {"seed": 1, "choices": "9"},
        {"seed": 1, "choices": "bad"},
    ):
        assert api.get(URL, params=params).status_code == 422
    assert api.post(URL, json={"seed": 42}).status_code == 405
    data = api.get(URL, params={"seed": 42}).json()
    assert data["hour"] == 1 and len(data["team"]["lines"]) == 4


def test_delayed_and_restored():
    from backend.intelligence.common import RuleError

    a = shift.play(109, "00")
    assert a["allowed"] == ["0"]
    assert a["receipts"][-1]["quality"]["status"] == "delayed"
    assert all(x["quality"] is None for x in a["current"].values())
    assert all(not q["routes"] for q in a["team"]["command"]["inquiries"].values())
    with pytest.raises(RuleError, match="unsupported_shift_choice"):
        shift.play(109, "001")
    b = shift.play(109, "000")
    assert b["receipts"][2]["quality"]["rows"] == 16
    assert b["hours"][2]["late"]
    assert a["receipts"][-1]["quality"]["status"] == "delayed"
    assert b["team"]["command"]["inquiries"]["DEMO-04"]["confidence"] == "contested"
    assert b["team"]["command"]["inquiries"]["DEMO-01"]["routes"]


def test_branch_and_replay():
    original = shift.play(109, "0")
    changed = shift.play(109, "1")
    assert changed["observed"]["production"] == original["observed"]["production"] - 4
    assert changed["observed"]["waste"] < original["observed"]["waste"]
    assert changed["baseline"] == original["observed"]
    assert changed["receipts"][0] == original["receipts"][0]
    assert shift.play(109, "0") == original
    for key in shift.LINES[1:]:
        for field in ("p", "w", "quality", "tags", "stops"):
            assert original["current"][key][field] == changed["current"][key][field]


def test_portal_errors_and_retries():
    from dataclasses import replace
    from backend.intelligence.common import RuleError
    from backend.ingestion import training_portal as p

    values = shift.sample(109, 1, "", shift.schedule(109))
    batch = shift.batch(109, 1, "", values)

    class Slow(p.FixturePortal):
        def status(self, ticket):
            return "pending"

    driver = p.Driver(Slow(10, batch))
    with pytest.raises(RuleError, match="download_unavailable"):
        p.retrieval.fetch(driver, "waste", 10)
    assert driver.polls == {"waste": 9}

    class Swapped(p.FixturePortal):
        def request(self, report, hour):
            return replace(super().request(report, hour), hour=hour + 1)

    class Broken(p.FixturePortal):
        def receive(self, ticket):
            return replace(super().receive(ticket), content=b"wrong")

    for cls, msg in ((Swapped, "wrong_export_ticket"), (Broken, "invalid_export")):
        with pytest.raises(RuleError, match=msg):
            p.read(cls(10, batch), 10)
    for kind in ("quality", "states", "waste"):
        with pytest.raises(RuleError, match="incomplete_export|invalid_export"):
            p.read(p.FixturePortal(10, {**batch, kind: batch[kind][:-1]}), 10)


def test_benchmark_and_export_parity(api):  # noqa: F811
    from backend.agents import shift_benchmark as suite
    from test_factory_demo import snapshot

    before = snapshot()
    r = api.get("/api/v1/studio/benchmark")
    assert r.status_code == 200
    report = r.json()
    assert report == suite.fixed()
    assert report["count"] == 256
    assert report["failures"] == []
    assert all(v["total"] > 0 and not v["errors"] for v in report["metrics"].values())
    assert report["metrics"]["classification"]["total"] == 8192
    assert report["metrics"]["priority"]["total"] == 2048
    assert report["metrics"]["withheld"]["total"] >= 1024
    f = report["forecast"]
    assert (
        f["n"]
        == 5120
        == sum(
            f[x]
            for x in (
                "true_positive",
                "true_negative",
                "false_positive",
                "false_negative",
            )
        )
    )
    assert f["mae"] > 0 and f["flat"] > 0 and f["misses"]
    # Keep the original pace regression below. Evaluate the new method and
    # advisory separately, including the trade-off before applying a margin.
    selected = report["selected"]
    assert selected["n"] == sum(selected["methods"].values()) == f["n"]
    assert selected["mae"] < min(f["flat"], f["mae"])
    assert selected["review_missed"] < f["false_negative"]
    assert selected["review_false"] < f["false_positive"]
    assert selected["point_missed"] <= selected["review_missed"]
    assert selected["point_false"] >= selected["review_false"]
    assert 0.85 < selected["covered"] / selected["n"] <= 1
    first = selected["misses"][0]
    example = shift.play(first["seed"], "0" * (first["hour"] - 1))
    assert (
        example["team"]["lines"][first["line"]]["decision"]["estimate"]["value"]
        == first["forecast"]
    )
    d = report["diagnosis"]
    # Pin the observation-only baseline. Report lost coverage separately from
    # precision so silence cannot improve the score without review.
    assert d["active"] == 3673 and d["attempts"] >= 2499
    assert 2450 * d["attempts"] <= d["matches"] * 2499
    assert f["mae"] <= 1.9556 and f["flat"] == 1.9191
    assert f["false_negative"] <= 1012 and f["false_positive"] <= 152
    for seed in (1, 42, 109):
        frames = []
        events = shift.schedule(seed)
        for h, rows in enumerate(suite.normalized(seed, events), 1):
            frames.append(rows)
            visible = frames.copy()
            if h == events[1]:
                visible[-1] = {eq: dict(row, quality=None) for eq, row in rows.items()}
            ref = shift.assess(visible, [])
            actual = api.get(
                URL, params={"seed": seed, "choices": "0" * (h - 1)}
            ).json()["team"]
            assert actual["command"]["queue"] == ref["command"]["queue"]
            for eq, line in actual["lines"].items():
                assert line["rate"] == ref["lines"][eq]["rate"]
                assert (
                    line["quality"]["counts"] == ref["lines"][eq]["quality"]["counts"]
                )
                assert (
                    line["decision"]["outlook"]
                    == ref["lines"][eq]["decision"]["outlook"]
                )
                assert (
                    actual["command"]["inquiries"][eq]["mode"]
                    == ref["command"]["inquiries"][eq]["mode"]
                )
    assert snapshot() == before


def test_benchmark_detects_regression(monkeypatch):
    from backend.agents import shift_benchmark as suite

    original = shift.assess

    def broken(*args):
        result = original(*args)
        result["lines"]["DEMO-01"]["state"] = "bad"
        return result

    monkeypatch.setattr(shift, "assess", broken)
    result = suite.run(1, 2)
    assert result["metrics"]["classification"]["errors"] == 16
    assert result["failures"][0]["seed"] == 1
