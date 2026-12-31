from backend.agents import open_shift as sim


def test_simulated_followup_and_delayed_recovery():
    def history(choices, eq="DEMO-01"):
        return sim.play(109, choices)["team"]["command"]["inquiries"][eq]["followups"]

    assert history("0") == [] and history("1", "DEMO-02") == []
    first = history("1")[0]
    assert first["status"] == "observed" and first["windows"] == 1
    assert history("10")[0]["status"] == "pending"
    recovered = history("100")[0]
    assert recovered["windows"] == 2 and recovered["status"] != "verified"
    assert history("1") == [first]


def test_overlap_failure_and_end_of_shift():
    from backend.agents.conversation import simulated

    both = sim.play(109, "11")["team"]["command"]["inquiries"]["DEMO-01"]["followups"]
    assert len(both) == 2 and all(x["status"] == "review" for x in both)
    rows = [
        {"m": dict(id=str(i), p=100, w=v, quality={"a": v}, tags={"a": v})}
        for i, v in enumerate([5, 3, 7, 2, 3, 2, 3, 1])
    ]

    def status(choices):
        return simulated("m", rows[: len(choices) + 1], choices, {"1": "a"})[0][
            "status"
        ]

    assert status("1") == "observed" and status("10") == "review"
    assert status("0000001") == "pending"


def test_case_followup_requires_independent_verification():
    from backend.agents.conversation import measured

    pulse = dict(
        status="verified",
        case_status="closed",
        tag="D-A",
        recurring=False,
        quality_check={"status": "lower", "counts": [10, 6, 4]},
        points=[
            {"report": str(i), "waste": v, "production": 100}
            for i, v in enumerate([20, 10, 5])
        ],
    )

    def read(stage="verified", **kw):
        return measured("example", dict(pulse, **kw), stage, "Check the report")

    assert read()["status"] == "verified"
    assert read("verify", case_status="awaiting_verification")["status"] == "observed"
    assert read(recurring=True)["status"] == "review"
    assert read(status="changed")["status"] != "verified"
    assert read(points=pulse["points"][:2])["status"] == "pending"
    assert read(quality_check={"status": "increased"})["status"] == "review"
    assert read(case_status="investigating") is None


def test_verified_reference_cutoff_recurrence_and_scoped_product(monkeypatch):
    from backend.agents import conversation, studio

    scope = dict(edition=2, channel="1", sku="Sample A", tag="D-A")
    run = dict(
        scope=scope,
        starts_at="2020-01-01T12:00:00",
        ends_at="2020-01-01T13:00:00",
        phase="attested",
        report="a",
        queue=[{"id": "A"}],
        index=0,
    )
    result = dict(
        action="A",
        status="verified",
        case_status="closed",
        recurring=False,
        quality_check={"status": "lower"},
        points=[{"starts_at": f"2020-01-01T{h}:00:00Z"} for h in [12, 13, 14]],
    )
    outcome = dict(
        case_id="one",
        report_id="a",
        case_status="closed",
        decision="approve",
        passed=True,
        comparable=True,
        post_source_current=True,
        baseline_source_current=True,
        change_pp=-1,
    )
    monkeypatch.setattr(studio, "current_pair", lambda *_: True)

    def references(cutoff=15, product="Sample A", **kw):
        return conversation.earlier(
            None,
            {"one": run},
            {"one": dict(result, **kw)},
            dict(scope, sku=product),
            [outcome],
            {"A": 1},
            f"2020-01-01T{cutoff}:00:00Z",
        )

    assert references() == {"A": {"count": 1, "latest": "2020-01-01T14:00:00Z"}}
    measured = [dict(x, waste=w, production=100) for x,w in zip(result["points"],[10,3,5])]
    assert references(points=measured)["A"]["reduction"] == 60
    assert not references(14)
    assert not references(product="Sample B")
    assert not references(recurring=True)
    assert not references(quality_check={"status": "pending"})
    assert not references(status="reassess")
    monkeypatch.setattr(studio, "current_pair", lambda *_: False)
    assert not references()


def test_complete_verified_references_are_bound_to_one_path(monkeypatch):
    from backend.agents import inquiry, studio
    from backend.intelligence import advanced

    eq = "DEMO-01"
    line = sim.play(109, "")["team"]["lines"][eq]
    edition, book = sim.library(eq)
    c = line["decision"]["candidates"][0]
    action = c["action"]
    scope = dict(edition=edition, tag=c["tag"], channel=c["channel"], sku="Sample A")
    run = dict(
        scope=scope,
        version=1,
        starts_at="2019-01-01T12:00:00",
        ends_at="2019-01-01T13:00:00",
        phase="attested",
        report="a",
        queue=[{"id": action}],
        index=0,
        pinned=book,
    )
    point = dict(
        version=1,
        starts_at=run["starts_at"],
        action=action,
        status="verified",
        case_status="closed",
        recurring=False,
        quality_check={"status": "lower"},
        points=[{"starts_at": f"2019-01-01T{h}:00:00Z"} for h in [12, 13, 14]],
    )
    outcome = dict(
        case_id="one",
        report_id="a",
        case_status="closed",
        decision="approve",
        passed=True,
        comparable=True,
        post_source_current=True,
        baseline_source_current=True,
        change_pp=-1,
    )
    monkeypatch.setattr(studio, "current_pair", lambda *_: True)
    monkeypatch.setattr(
        advanced,
        "action_outcomes_in_tx",
        lambda *_: dict(recurrences=[], outcomes=[outcome]),
    )

    def steps():
        history = inquiry.experience(
            None, eq, edition, {"one": run}, {"one": point}, line["start"]
        )
        paths = inquiry.routes(line["decision"], book, history)
        return {
            r["sku"]: s
            for r in paths
            for s in r["steps"]
            if s["action"] == action
            and r["tag"] == c["tag"]
            and r["channel"] == c["channel"]
        }

    result = steps()
    assert result["Sample A"]["earlier"]["count"] == 1
    assert result["Sample B"]["earlier"] is None
    point["recurring"] = True
    result = steps()
    assert result["Sample A"]["earlier"] is None and result["Sample A"]["repeated"] == 1
    assert result["Sample A"]["referred"] and not result["Sample B"]["referred"]
