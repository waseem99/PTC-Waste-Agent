import pytest

from backend.agents import lab
from backend.ingestion import schedule
from backend.intelligence.common import RuleError
from test_shift_supervisor import api, EQ  # noqa:F401


def test_scenarios():
    for name in lab.STORIES:
        frames = lab.play(EQ, name, "scripted")
        assert len(frames) == 8
        assert frames[-1]["forecast"] is None
    assert lab.play(EQ, "failure", "scripted")[-1]["state"] == "escalate"
    assert lab.play(EQ, "recovery", "scripted")[-1]["state"] == "review"
    assert lab.play(EQ, "recurrence", "scripted")[-1]["state"] == "recurrence"


def test_routes():
    with pytest.raises(RuleError):
        schedule.routes("waste=quality,quality=waste,states=states")


def test_learning_is_scoped_and_reviewed():
    runs, pulse = {}, {}

    def add(
        cid,
        action="a",
        tag="D-A",
        edition=0,
        status="verified",
        quality="lower",
        repeated=False,
    ):
        runs[cid] = dict(
            version=1,
            phase="attested",
            scope=dict(tag=tag, edition=edition, channel="1", sku="A"),
            pinned=dict(actions={action: dict(component="Intake", hypothesis="Check")}),
        )
        pulse[cid] = dict(
            version=1,
            action=action,
            case_status="closed",
            starts_at=cid,
            status=status,
            recurring=repeated,
            quality_check=dict(status=quality),
        )

    add("one")
    add("two", quality="pending")
    add("three", "b", repeated=True)
    add("four", "c", status="reassess")
    add("five", "c", status="reassess")
    add("six", "c", edition=1)
    add("seven", "d", tag="D-B")
    add("eight", "e", status="withdrawn")
    add("nine", "f")
    pulse["nine"]["version"] = 2
    groups = lab.learning(runs, pulse, 0)
    assert len(groups) == 3
    old, other, result = groups
    assert old["leaders"] == [] and other["leaders"] == ["d"]
    assert result["leaders"] == ["a"] and result["review"]
    cases = {a["action"]: a for a in result["actions"]}
    assert set(cases) == {"a", "b", "c"}
    assert cases["a"]["pending"] == 1 and cases["a"]["verified"] == 1
    assert cases["b"]["repeated"] == 1 and cases["c"]["flag"]
    add("ten", "g")
    assert set(lab.learning(runs, pulse, 0)[-1]["leaders"]) == {"a", "g"}


def test_controls_and_isolation(api):  # noqa:F811
    url = "/api/v1/studio/practice"
    args = dict(equipment_id=EQ, role="operator", story="failure")
    for eq in lab.PROFILES:
        for story in lab.STORIES:
            for response in lab.RESPONSES:
                frames = lab.play(eq, story, response)
                assert len(frames) == 8
                if story == "gap":
                    assert frames[4]["rate"] is frames[4]["forecast"] is None
                if response == "effective" and story != "defect":
                    assert frames[-1]["state"] == "review"
    assert api.get(url, params=args).json()["frames"][-1]["state"] == "escalate"
    for k in ("equipment_id", "story", "role", "response"):
        assert api.get(url, params=args | {k: "invalid"}).status_code == 422
    assert api.post(url, json=args).status_code == 405
    assert api.get("/api/v1/studio/imports?role=operator").status_code == 403


def test_restart_and_receipts(api, monkeypatch):  # noqa:F811
    from sqlalchemy import text

    engine = schedule.build_engine()
    url = "/api/v1/studio/imports?role=manager"
    assert not api.get(url).json()["enabled"]
    with pytest.raises(RuleError, match="disabled"):
        list(schedule.run(engine, 17))
    monkeypatch.setenv("DEMO_RETRIEVAL_ENABLED", "1")
    alt = "waste=rejects,quality=samples,states=events"
    with pytest.raises(RuleError, match="download_unavailable"):
        list(schedule.run(engine, 17, route_text=alt, interrupt="quality"))
    view = api.get(url).json()
    assert view["next_hour"] == 16 and view["accepted"] == 0
    assert view["journal"][0]["attempts"]["quality"] == 3
    assert list(schedule.run(engine, 17, route_text=alt))[0]["hour"] == 16
    assert list(schedule.run(engine, 17)) == []
    assert list(schedule.run(engine, 18))[0]["hour"] == 17
    view = api.get(url).json()
    assert view["next_hour"] == 18 and not view["issues"]
    assert all(f["aligned"] and f["lines"] == 4 for f in view["feeds"])
    with engine.begin() as conn:
        conn.execute(
            text(
                "UPDATE source_versions SET sha256='broken' WHERE external_key='training-17-states'"
            )
        )
    assert "states_receipt" in api.get(url).json()["issues"]
    with pytest.raises(RuleError, match="reconciliation_required"):
        list(schedule.run(engine, 19))
    engine.dispose()


def test_gap_before_latest_sample_stops_schedule(api, monkeypatch):  # noqa:F811
    from sqlalchemy import text

    monkeypatch.setenv("DEMO_RETRIEVAL_ENABLED", "1")
    engine = schedule.build_engine()
    with engine.begin() as conn:
        conn.execute(
            text(
                "DELETE FROM quality_observations WHERE observed_at=(SELECT min(observed_at) FROM quality_observations)"
            )
        )
    result = schedule.monitor(engine, "reviewer")
    assert "quality_gap" in result["issues"] and result["next_hour"] is None
    with pytest.raises(RuleError, match="reconciliation_required"):
        list(schedule.run(engine, 17))
    engine.dispose()


def test_inconclusive_quality_cannot_recommend():
    from backend.agents import adaptive

    runs = {
        cid: dict(scope=dict(tag="D-A", edition=0, channel="1", sku="A"))
        for cid in "abcd"
    }
    pulse = {
        cid: dict(
            status="verified",
            recurring=False,
            starts_at=cid,
            action="a",
            quality_check=dict(status=status),
        )
        for cid, status in zip(
            "abcd", ["lower", "pending", "increased", "not_sustained"]
        )
    }
    result = adaptive.learn(runs, pulse)["b"]["a"]
    assert result["reviewed"] == result["flagged"] == 1
    assert result["examples"] == ["c", "a"]
