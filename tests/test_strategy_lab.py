import pytest

from backend.agents import strategy_lab as lab
from test_shift_supervisor import api  # noqa: F401


def test_paired_shift():
    result = lab.compare(109)
    assert result == lab.compare(109)
    assert len(result["runs"]) == 4
    base = result["runs"]["observe"]
    assert base["score"]["responses"] == 0
    for run in result["runs"].values():
        score = run["score"]
        assert run["frames"][0]["lines"] == base["frames"][0]["lines"]
        assert len(run["frames"]) == 8
        assert score["avoided"] == base["score"]["waste"] - score["waste"]
        assert (
            score["cost"]
            == base["score"]["production"] - score["production"]
            == 4 * score["responses"]
        )
        assert score["diagnosed"] + score["missed"] == len(run["audit"])
        assert score["unnecessary"] <= score["ineffective"] <= score["responses"]
        for f in run["frames"]:
            if f["late"] or f["hour"] == 8:
                assert not f["action"]
            if f["late"]:
                assert not f["signals"] and not f["eligible"]
                assert all(row["quality"] is None for row in f["lines"].values())
            if f["action"]:
                assert f["action"] in f["eligible"]


def test_read_only_demo_routes(api):  # noqa: F811
    url = "/api/v1/studio/strategy-lab"
    for bad in ("", "0", "1000000", "1e7", "abc"):
        assert api.get(url, params={"seed": bad}).status_code == 422
    assert api.post(url, json={"seed": 109}).status_code == 405
    result = api.get(url, params={"seed": 109}).json()
    assert result["version"] == lab.VERSION and result["seed"] == 109
    assert result["runs"]["coordinated"]["frames"][3]["late"]
    assert api.get("/api/v1/studio/strategy-benchmark").json() == lab.benchmark()
    assert api.post("/api/v1/studio/strategy-benchmark").status_code == 405
    for seed in (True, -1, 1_000_000, "5"):
        with pytest.raises(lab.RuleError, match="invalid_shift"):
            lab.compare(seed)


def test_scenario_coverage_and_cutoff():
    run = lab.compare(109)["runs"]["coordinated"]
    frames = run["frames"]
    assert frames[0]["shared"] == ["D-A"]
    assert frames[1]["multiple"] == ["DEMO-04"]
    assert frames[4]["recovered"] and frames[3]["late"]
    assert any(f["intermittent"] for f in frames)
    assert any(f["returning"] for f in frames)
    for i, f in enumerate(frames):
        assert f["hour"] == i + 1
        assert all(row["w"] == sum(row["tags"].values()) for row in f["lines"].values())
        if f["action"]:
            assert f["action"] not in f["intermittent"]
            assert all(
                not g["action"] or g["action"][0] != f["action"][0]
                for g in frames[max(i - 2, 0) : i]
            )
    # Change every future report while preserving the opening observation.
    events, _ = lab.schedule(109)
    line = lab.sim.LINES[0]
    extra = lab.Episode(line, "D-A", 2, 8, 8, 60)
    assert lab.report(109, events, 1, []) == lab.report(109, events + [extra], 1, [])
    assert lab.report(109, events, 2, [None]) != lab.report(
        109, events + [extra], 2, [None]
    )


def test_blind_shift_variants(monkeypatch):
    # Outside both the generator's event template and the reference benchmark.
    line = lab.sim.LINES[1]
    for episode in (
        [],
        [lab.Episode(line, "D-A", 3, 3, 11, 80)],
        [lab.Episode(line, "D-B", 8, 8, 9, 60)],
    ):
        monkeypatch.setattr(lab, "schedule", lambda seed: (episode, 3))
        for r in lab.compare(38087)["runs"].values():
            score = r["score"]
            assert score["responses"] == score["avoided"] == score["cost"] == 0
            if not episode or episode[0].start == 3:
                assert score["missed"] == len(episode)
                assert score["latency"] is None


def test_effect_attribution_and_recurrence():
    line = lab.sim.LINES[0]
    pair = (line, "D-A")
    events = [lab.Episode(*pair, 1, 3, 10, 80), lab.Episode(*pair, 5, 6, 12, 0)]
    actions = [pair, pair, pair, None, pair, None, None, None]
    frames = [
        dict(
            hour=h,
            action=action,
            diagnoses=[pair] if h in (1, 2) else [],
            lines=lab.report(86, events, h, actions[: h - 1]),
        )
        for h, action in enumerate(actions, 1)
    ]
    audit = lab.evaluate(86, events, frames)
    assert [r["found"] for r in audit] == [1, None]
    assert frames[0]["outcome"] == "effective"
    assert frames[1]["outcome"] == "ineffective" and frames[1]["marginal"] == 0
    assert frames[2]["outcome"] == "unnecessary"
    assert frames[4]["outcome"] == "ineffective"
    assert (
        frames[4]["lines"][line]["w"]
        == lab.report(86, events, 5, [None] * 4)[line]["w"]
    )


def test_reserved_shift_regression():
    b = lab.benchmark()
    assert b["first"] == 810001 and b["count"] == 64
    expected = {
        "observe": (49, 0, 0, 624, 0),
        "immediate": (49, 329, 114, 625, 1762),
        "sustained": (247, 188, 52, 759, 939),
        "coordinated": (58, 273, 75, 636, 1701),
    }
    for policy, s in b["scores"].items():
        assert (
            s["missed"],
            s["responses"],
            s["unnecessary"],
            s["hours"],
            s["avoided"],
        ) == expected[policy]
        assert s["diagnosed"] + s["missed"] == 581
        assert s["latency"] == round(s["hours"] / s["diagnosed"], 3)
        assert s["rate"] == round(100 * s["waste"] / s["production"], 4)
        assert s["production"] + s["cost"] == 245693
        assert s["waste"] + s["avoided"] == 21073
    for metric, e in b["examples"].items():
        assert (
            lab.compare(e["seed"])["runs"]["coordinated"]["score"][metric] == e["value"]
        )
