from concurrent.futures import ThreadPoolExecutor
from sqlalchemy import text
from backend.db import build_engine
from backend.agents.factory import FOCUS
from test_shift_supervisor import api  # noqa: F401

URL = "/api/v1/studio/factory"


def get(client, story, frame):
    r = client.get(URL, params=dict(story=story, frame=frame))
    assert r.status_code == 200, r.text
    return r.json()


def snapshot():
    db = build_engine()
    try:
        with db.connect() as conn:
            return {
                table: conn.execute(
                    text("SELECT * FROM " + table + " ORDER BY rowid")
                ).all()
                for table in (
                    "cases",
                    "case_context",
                    "configuration_versions",
                    "waste_reports",
                    "machine_intervals",
                    "quality_observations",
                    "source_versions",
                    "audit_events",
                    "case_commands",
                    "case_reviews",
                    "corrective_actions",
                )
            }
    finally:
        db.dispose()


def test_factory_demo(api, monkeypatch):  # noqa: F811
    monkeypatch.setenv("DEMO_WRITE_ENABLED", "0")
    monkeypatch.setenv("DEMO_SHIFT_LENGTH", "12")
    before = snapshot()
    start = get(api, "recovery", 1)
    assert start["hour"] == 1 and start["case"] is None
    assert get(api, "recovery", 3)["case"]["status"] == "open"
    with ThreadPoolExecutor(max_workers=2) as workers:
        a, b = list(workers.map(lambda _: get(api, "recovery", 4), range(2)))
    assert a == b and a["case"]["status"] == "action_recorded"
    assert len(a["receipts"]) == 3
    assert get(api, "recovery", 5)["case"]["stage"] == "watch"
    assert get(api, "recovery", 6)["case"]["stage"] == "verify"
    result = get(api, "recovery", 7)
    assert result["case"]["stage"] == "verified"
    assert result["case"]["quality"] == "lower"
    assert (
        result["team"]["command"]["inquiries"][FOCUS]["followups"][0]["status"]
        == "verified"
    )
    assert [h["lines"][FOCUS]["inspections"] for h in result["hourly"][2:]] == [
        16,
        2,
        2,
    ]
    assert len(set(result["case"]["reports"])) == 3
    assert result["events"][-1] == dict(hour=5, kind="approve", role="reviewer")
    assert get(api, "recovery", 1) == start
    assert get(api, "recovery", 4) == a
    assert snapshot() == before


def test_exceptions(api):  # noqa: F811
    failed = get(api, "failure", 10)
    assert (
        failed["case"]["status"] == "escalated"
        and failed["case"]["stage"] == "escalate"
    )
    assert not any(v["kind"] == "approve" for v in failed["events"])
    assert get(api, "recurrence", 7)["case"]["stage"] == "verified"
    repeat = get(api, "recurrence", 9)
    assert repeat["case"]["stage"] == "escalate"
    assert (
        repeat["team"]["command"]["inquiries"][FOCUS]["followups"][0]["status"]
        == "review"
    )
    assert repeat["team"]["command"]["lines"][FOCUS]["verified"] == 0
    assert repeat["case"]["id"] != failed["case"]["id"]
    for story, frame in [("failure", 11), ("other", 1), ("watch", 0), ("recovery", 25)]:
        assert api.get(URL, params=dict(story=story, frame=frame)).status_code == 422
    assert api.post(URL, json={"story": "recovery", "frame": 7}).status_code == 405


def test_continuous_day(api):  # noqa: F811
    before = snapshot()
    leaders = set()
    for frame in range(1, 25):
        result = get(api, "watch", frame)
        assert (
            result["hour"] == frame == len(result["hourly"]) == len(result["receipts"])
        )
        assert all(v["kind"] == "arrival" for v in result["events"])
        data = result["team"]
        assert len(data["lines"]) == 4 and data["aligned"]
        leaders.update(data["priority"])
        start = (frame - 1) // 8 * 8
        for eq, line in data["lines"].items():
            rows = [r["lines"][eq] for r in result["hourly"][start:]]
            assert len(line["observed"]) == len(rows)
            assert line["production"] == sum(r["production"] for r in rows)
            assert line["waste"] == sum(r["waste"] for r in rows)
            assert line["rate"] == round(100 * line["waste"] / line["production"], 4)
        p = sum(line["production"] for line in data["lines"].values())
        n = sum(line["waste"] for line in data["lines"].values())
        assert result["shift"] == dict(
            production=p,
            waste=n,
            rate=round(100 * n / p, 4),
            breaches=sum(len(e["lines"]) for e in result["events"][start:]),
        )
        receipt = result["receipts"][-1]
        assert receipt["waste"]["rows"] == 4 and receipt["quality"]["rows"] == 16
    assert get(api, "watch", 24) == result
    assert get(api, "watch", 1)["hour"] == 1
    assert len(leaders) >= 3
    assert snapshot() == before


def test_failed_import_restarts_cleanly(api, monkeypatch):  # noqa: F811
    from backend.agents import factory

    before = snapshot()
    ingest = factory.ingest
    attempted = []

    def interrupt(*args, **kwargs):
        if kwargs["kind"] == "quality" and not attempted:
            attempted.append(kwargs["external_key"])
            return type("Rejected", (), {"status": "rejected"})()
        return ingest(*args, **kwargs)

    monkeypatch.setattr(factory, "ingest", interrupt)
    r = api.get(URL, params=dict(story="recovery", frame=1))
    assert r.status_code == 422
    retry = get(api, "recovery", 1)
    assert len(retry["receipts"]) == len(retry["events"]) == 1
    assert retry["receipts"][0]["waste"]["rows"] == 4
    assert snapshot() == before
