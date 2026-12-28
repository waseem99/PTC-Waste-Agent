import pytest
from backend.agents import team
from backend.ingestion import retrieval
from backend.db import build_engine
from backend.intelligence.common import RuleError
from test_shift_supervisor import api  # noqa: F401


def test_projection():
    points = [dict(p=100, w=7), dict(p=200, w=6), dict(p=100, w=4), dict(p=100, w=5)]
    view = team.project(points, 2)
    assert view["rate"] == 4.4
    assert view["forecast"] == pytest.approx(
        (22 + 10) / (500 + 800 / 3) * 100, abs=0.001
    )
    assert team.project(points[:2], 4)["forecast"] is None
    assert team.project(points, 0)["forecast"] is None
    assert team.project(points + [None], 1) is None


def test_agent_workflow(api, monkeypatch):  # noqa: F811
    url = "/api/v1/studio/team"
    assert api.get(url + "?role=stranger").status_code == 422
    data = api.get(url + "?role=operator").json()
    assert data["priority"] == ["DEMO-03"]
    line = data["lines"]["DEMO-03"]
    assert line["state"] == "critical" and line["remaining"] == 2
    assert line["rate"] == pytest.approx(100 * 40 / 750, abs=0.001)
    assert set(line["quality"]["counts"]) == {"D-A", "D-B"}
    assert [e["agent"] for e in line["exchange"]] == ["Waste", "Quality", "Technical"]
    assert line["paths"] and len(line["reports"]) == 6
    assert line["end"].startswith("2020-01-01T16")
    monkeypatch.setenv("DEMO_SHIFT_START_UTC", "0")
    assert api.get(url + "?role=manager").json()["lines"]["DEMO-03"]["forecast"] is None
    monkeypatch.setenv("DEMO_SHIFT_START_UTC", "99")
    assert api.get(url + "?role=manager").status_code >= 400


def test_download(api, monkeypatch):  # noqa: F811
    engine = build_engine()
    with pytest.raises(RuleError):
        retrieval.collect(engine, 16)
    monkeypatch.setenv("DEMO_RETRIEVAL_ENABLED", "1")
    assert retrieval.collect(engine, 16)["status"] == "accepted"
    assert retrieval.collect(engine, 16)["status"] == "duplicate"
    assert (
        api.get("/api/v1/studio/team?role=reviewer").json()["lines"]["DEMO-01"][
            "remaining"
        ]
        == 1
    )
    engine.dispose()


def test_gaps_and_alignment():
    one = dict(id="one", tags={"D-A": 1}, quality={"D-B": 1}, stops=0)
    two = dict(id="two", tags={"D-B": 1}, quality={"D-A": 1}, stops=1)
    assert team.quality_agent([one, two])["matches"] == []
    assert team.quality_agent([one, {**two, "quality": None}])["counts"] is None
    assert team.technical_agent(dict(matches=[dict(tag="D-X")]), None)[0] == []


def test_failed_batches(api, monkeypatch):  # noqa: F811
    monkeypatch.setenv("DEMO_RETRIEVAL_ENABLED", "1")
    engine = build_engine()
    sim = retrieval.Simulator()

    class Broken:
        calls = 0
        mode = "missing"

        def download(self, kind, hour):
            if kind == "states":
                self.calls += 1
                if self.mode == "late":
                    raise TimeoutError()
                if self.mode == "missing":
                    raise FileNotFoundError()
                if self.mode == "wrong":
                    return sim.download(kind, hour + 1)
                return retrieval.Export(b"broken", "bad")
            return sim.download(kind, hour)

    for mode, expected in [
        ("missing", "export_missing"),
        ("wrong", "incomplete_export"),
        ("late", "download_unavailable"),
        ("corrupt", "invalid_export"),
    ]:
        driver = Broken()
        driver.mode = mode
        with pytest.raises(RuleError, match=expected):
            retrieval.collect(engine, 16, driver)
        assert driver.calls == (3 if mode == "late" else 1)
    with pytest.raises(RuleError, match="unexpected_training_window"):
        retrieval.collect(engine, 17)
    assert retrieval.collect(engine, 16)["status"] == "accepted"
    with pytest.raises(RuleError, match="conflicting_export"):
        retrieval.collect(engine, 16, retrieval.Simulator("persist"))
    assert retrieval.collect(engine, 17)["files"]["quality"]["rows"] == 16
    engine.dispose()


def test_configurable_shift(monkeypatch):
    monkeypatch.setenv("DEMO_SHIFT_LENGTH", "12")
    monkeypatch.setenv("DEMO_SHIFT_START_UTC", "22")
    assert team.policy()[:2] == (22, 12)
    for lower, upper in [("nan", "5"), ("6", "6"), ("2", "101"), ("0", "10")]:
        monkeypatch.setenv("DEMO_WARNING_PERCENT", lower)
        monkeypatch.setenv("DEMO_CRITICAL_PERCENT", upper)
        with pytest.raises(RuleError):
            team.policy()


def test_quality_follow_up(monkeypatch):
    from backend.intelligence import quality

    hours = [
        {
            "defect_quantities": {"D-A": v},
            "source_ids": [str(i)],
            "intervals": [{"defects": {"D-A": v}}] * 4,
        }
        for i, v in enumerate((6, 3, 4))
    ]
    monkeypatch.setattr(
        quality,
        "quality_metrics_in_tx",
        lambda conn, eq, at, end, **kw: {"quality": hours[at.hour]},
    )
    run = {"starts_at": "2020-01-01T00:00:00", "ends_at": "2020-01-01T01:00:00"}
    point = {
        "tag": "D-A",
        "points": [{"starts_at": f"2020-01-01T0{n}:00:00Z"} for n in range(3)],
    }

    def assess():
        team.quality_outcomes(None, "DEMO-01", {"id": run}, {"id": point})
        return point["quality_check"]["status"]

    assert assess() == "lower"
    hours[2]["defect_quantities"]["D-A"] = 8
    assert assess() == "increased"
    hours[2]["intervals"][2] = {"defects": None}
    assert assess() == "pending"
