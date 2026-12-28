from backend.agents import inquiry
from test_shift_supervisor import api, EQ  # noqa: F401


def test_snapshot(api):  # noqa: F811
    url = "/api/v1/studio/team?role="
    data = api.get(url + "operator").json()
    cmd = data["command"]
    assert cmd["queue"][0]["ids"] == cmd["leaders"] == [EQ]
    p = cmd["inquiries"][EQ]
    assert p["mode"] == "inspect" and p["routes"]
    assert (
        p["key"] == api.get(url + "operator").json()["command"]["inquiries"][EQ]["key"]
    )
    assert (
        p["key"] != api.get(url + "manager").json()["command"]["inquiries"][EQ]["key"]
    )
    assert len({k for g in cmd["queue"] for k in g["ids"]}) == sum(
        len(g["ids"]) for g in cmd["queue"]
    )
    assert p["routes"][0]["tag"] == "D-A"
    assert p["routes"][0]["steps"][0]["component"] == "Inspection"
    assert p["confidence"] != "confirmed"


def test_challenge():
    rows = [
        dict(id=str(i), tags={"D-A": 5}, quality={"D-A": 2}, stops=0) for i in range(3)
    ]
    rows[-1]["quality"] = {"D-B": 3}
    obs = inquiry.observe(rows)
    assert obs["challenge"] and obs["latest_quality"] == ["D-B"]
    rows[-1]["quality"] = {"D-A": 4}
    obs = inquiry.observe(rows)
    assert not obs["challenge"] and obs["matches"] == ["D-A"]


def test_preventive_advice_and_disputed_latest_hour():
    from backend.agents import command, decisions, studio
    from test_shift_decisions import rows, END, POLICY

    _, book = studio.active([], EQ)
    hourly = rows(0, 0, 5, 6, 7)
    d = decisions.assess(hourly, END, POLICY, book)
    line = dict(
        state="normal",
        decision=d,
        recent=inquiry.observe(hourly),
        rate=3.6,
        start="A",
        end="B",
        waste=18,
        production=500,
    )
    work = command.summarize(line, [])
    p = inquiry.prepare(EQ, "manager", line, work, book, {})
    assert p["mode"] == "prevent" and p["routes"]
    assert "16:00 UTC" in p["messages"][0]["text"]
    hourly[-1]["quality"] = {"D-B": 1}
    line["recent"] = inquiry.observe(hourly)
    disputed = inquiry.prepare(EQ, "manager", line, work, book, {})
    assert disputed["confidence"] == "contested" and not disputed["routes"]
    assert [m["agent"] for m in disputed["messages"]] == [
        "Waste",
        "Quality",
        "Waste",
        "Technical",
    ]
    assert disputed["key"] != p["key"]
    tied = {"M1": line, "M2": line, "M3": line}
    cases = {"M1": work, "M2": work, "M3": dict(work, alerts=[dict(kind="escalate")])}
    assert [g["ids"] for g in inquiry.queue(tied, cases, True)] == [
        ["M3"],
        ["M1", "M2"],
    ]
    assert not inquiry.queue(tied, cases, False)
    for stage in ("hold", "watch", "resume", "escalate", "verify"):
        blocked = inquiry.prepare(
            EQ, "manager", line, dict(work, stage=stage, step="Review"), book, {}
        )
        assert blocked["mode"] == stage and not blocked["routes"]


def test_credits_scoped_to_one_mapping_and_product():
    from backend.agents import decisions, studio
    from test_shift_decisions import rows, END, POLICY

    _, book = studio.active([], EQ)
    d = decisions.assess(rows(2, 3, 5, 6, 7), END, POLICY, book)
    options = inquiry.routes(
        d, book, {("D-A", "1", "Sample A"): ({"TEST-02": 2, "TEST-03": 3}, {"TEST-03"})}
    )
    a, b = options
    assert a["steps"][0]["action"] == "TEST-02"
    assert a["steps"][0]["prior"] == 2
    assert a["steps"][-1]["referred"] and a["steps"][-1]["prior"] == 0
    assert b["sku"] == "Sample B" and not any(
        s["prior"] or s["referred"] for s in b["steps"]
    )


def test_observation_update_and_scope(api, monkeypatch):  # noqa: F811
    from backend.ingestion import retrieval
    from backend.db import build_engine

    url = "/api/v1/studio/team?role=operator"
    old = api.get(url).json()["command"]
    db = build_engine()
    monkeypatch.setenv("DEMO_RETRIEVAL_ENABLED", "1")
    try:
        retrieval.collect(db, 16)
        current = api.get(url).json()["command"]
        assert current["inquiries"][EQ]["key"] != old["inquiries"][EQ]["key"]
        assert current["queue"][0]["ids"] == current["leaders"]
        retrieval.collect(db, 16)
        assert api.get(url).json()["command"] == current
    finally:
        db.dispose()
