from backend.agents import open_shift as shift


def test_selected_before_outcome_and_no_transfer_after_response():
    assert (
        shift.play(109, "0")["team"]["lines"]["DEMO-01"]["decision"]["estimate"] is None
    )
    a = shift.play(109, "00")["team"]
    b = shift.play(109, "10")["team"]

    def estimate(data, i):
        return data["lines"][f"DEMO-0{i}"]["decision"]["estimate"]

    assert estimate(a, 1)["interval"]
    assert estimate(b, 1)["interval"] is None
    assert estimate(a, 2) == estimate(b, 2)
    assert estimate(shift.play(109, "0000000")["team"], 1) is None


def test_automatic_review_and_hold():
    a = shift.play(109, "")["team"]["command"]["inquiries"]["DEMO-01"]["review"]
    assert a["active"] and a["options"]
    for path, eq in (("00", "DEMO-01"), ("000", "DEMO-04")):
        item = shift.play(109, path)["team"]["command"]["inquiries"][eq]
        assert not item["review"]["options"] and not item["review"]["hypotheses"]
        assert item["review"]["gaps"] and item["review"]["status"] == "hold"


def test_local_forecast_compares_chronologically_and_no_foreign_calibration():
    from backend.agents import team
    from test_shift_decisions import rows, END, POLICY

    for values, method in [((9, 1, 1, 1, 3), "flat"), ((1, 4, 6, 7, 8), "pace")]:
        series = rows(*values)
        for row in series:
            row["source"] = "fixture"
            row["stops"] = None
        line = team.from_window(
            series, ["fixture"], END, POLICY, *shift.library("DEMO-01")
        )
        e = line["decision"]["estimate"]
        assert e["method"] == method and e["samples"] == 2
        assert e["value"] == (line["rate"] if method == "flat" else line["forecast"])
        assert e["interval"] is None and e["basis"] == "within_shift"
    series[1]["p"] = 0
    assert (
        team.from_window(series, [], END, POLICY, *shift.library("DEMO-01"))["state"]
        == "unknown"
    )


def test_review_compares_delays_and_respects_case_and_input_scope():
    from backend.agents import inquiry, review

    line = shift.play(109, "")["team"]["lines"]["DEMO-01"]
    _, book = shift.library("DEMO-01")
    work = dict(stage="investigate", tasks=[], step="Confirm sample.")
    p = inquiry.prepare("DEMO-01", "operator", line, work, book, {})
    r = p["review"]
    assert r["options"] == [
        dict(
            tag="D-A",
            hours=2,
            now=7.2,
            wait=3.6,
            samples=1,
            cost=4,
            paired=dict(improved=26, trials=36, saved=5.5),
        )
    ]
    assert [h["tag"] for h in r["hypotheses"]] == ["D-A", "D-B"]
    assert not r["hypotheses"][1]["lead"]
    tasks = [dict(closed=False, step="Confirm ownership.")]
    other = inquiry.prepare(
        "DEMO-01", "operator", line, dict(work, tasks=tasks), book, {}
    )
    assert other["review"]["status"] == "existing" and not other["review"]["options"]
    assert other["review"]["question"] == "Confirm ownership."
    row = dict(tags={"D-A": 10}, w=10)
    assert review.compare([row], 1)["D-A"]["wait"] == 0
    assert review.compare([row], 0) == {}
    assert review.compare([dict(row, tags=None), row], 1) == {}
    assert review.compare([dict(row, w=9)], 1) == {}


def test_unseen_future_does_not_change_review_or_selected_estimate(monkeypatch):
    from backend.agents import projection

    a = shift.play(212, "000")
    original = shift.sample

    def no_future(seed, hour, history, events):
        if seed == 212:
            assert hour <= 4
        return original(seed, hour, history, events)

    monkeypatch.setattr(shift, "sample", no_future)
    shift.export.cache_clear()
    assert a == shift.play(212, "000")
    groups, rules, radii = projection.reference()
    assert len(rules) == 20 and all(radii[k] > 0 for k in rules)
    for k, (method, errors) in rules.items():
        assert errors[method] == min(errors.values())
        assert sum(count for count, *_ in groups[k].values()) == 512
