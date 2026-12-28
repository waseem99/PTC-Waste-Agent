"""Advisory-only decisions on synthetic evidence."""

from datetime import datetime, timedelta
from backend.agents.adaptive import learn, signal, branches
from test_shift_supervisor import api, EQ  # noqa: F401


def sample():
    start = datetime(2020, 1, 1)
    return [
        dict(
            id=str(i),
            source_id="x",
            production=100 if i != 7 else 200,
            starts_at=start + timedelta(hours=i),
            ends_at=start + timedelta(hours=i + 1),
            waste=10 if i < 8 else 12,
        )
        for i in range(16)
    ]


def test_arrival():
    rows = sample()
    assert signal(rows)["previous"]["production"] == 900
    assert signal(rows)["direction"] == "rising"
    for bad in [rows[1:], rows[:8] + rows[7:15], rows[::-1]]:
        assert signal(bad) is None
    for field, v in [("production", 0), ("waste", 201), ("source_id", ""), ("id", "0")]:
        changed = [*rows[:-1], rows[-1] | {field: v}]
        assert signal(changed) is None
    assert signal([r | dict(waste=0) for r in rows])["direction"] == "steady"


def test_latest(api):  # noqa: F811
    r = api.get(
        "/api/v1/studio/pulse", params={"equipment_id": EQ, "role": "operator"}
    ).json()
    other = api.get(
        "/api/v1/studio/pulse", params={"equipment_id": EQ, "role": "manager"}
    ).json()
    assert other["pending"]["count"] == 14 and other["pending"]["oldest"]
    assert r["pending"] == dict(count=0, recurring=0, oldest=None)
    assert r["latest"]["current"]["waste"] == 54
    assert len(r["latest"]["reports"]) == 16
    assert r["latest"]["direction"] == "falling"


def test_learn():
    def run(k, **changes):
        return dict(
            scope=dict(tag="A", edition=1, channel="1", sku="sample"),
            case_id=k,
            index=0,
            queue=[dict(id="one")],
            **changes,
        )

    runs = {k: run(k) for k in "abcdefghi"}
    pulses = {
        k: dict(status="reassess", recurring=False, starts_at=k, action="one")
        for k in runs
    }
    pulses["b"]["status"] = "verified"
    pulses["c"].update(status="verified", recurring=True)
    pulses["d"]["status"] = "wait"
    for k, field in zip("efgh", ["channel", "sku", "tag", "edition"]):
        runs[k]["scope"][field] = "other"
    pulses["i"]["action"] = "two"
    history = learn(runs, pulses)
    group = history["a"]["one"]
    assert (
        group["reviewed"] == 1 and group["flagged"] == 1 and not group["review_library"]
    )
    assert history["a"]["two"]["flagged"] == 1
    assert group["examples"] == ["c", "b"]
    pulses["d"]["status"] = "reassess"
    assert learn(runs, pulses)["a"]["one"]["review_library"]


def test_replan():
    queue = [
        dict(id="one", reasons=["A + B · match", "A + C · match"], prior=1),
        dict(id="two", reasons=[], prior=0),
    ]
    state = dict(index=0, queue=queue)
    path = branches(state, dict(status="review", case_status="investigating"), {})
    assert path["otherwise"] == "two" and path["basis"] == "signals"
    for status in [
        "changed",
        "withdrawn",
        "deviation",
        "missing",
        "compare",
        "restart",
        "reassess",
        "refer",
    ]:
        assert (
            branches(state, dict(status=status, case_status="investigating"), {})[
                "otherwise"
            ]
            is None
        )
    assert (
        branches(
            state,
            dict(status="review", case_status="investigating"),
            {"one": {"review_library": True}},
        )["step"]
        == "review_library"
    )
    assert (
        branches(state, dict(status="review", case_status="awaiting_verification"), {})[
            "otherwise"
        ]
        is None
    )


def test_inference_profile():
    from qa.check_local_ranking import evaluate_signals

    def simulated(options, flags):
        for flag, tool in [
            ("incomplete", "coverage"),
            ("recurring", "history"),
            ("coincident", "stops"),
            ("quality_signal", "quality"),
        ]:
            if flags[flag]:
                return tool
        return "trend"

    assert evaluate_signals(simulated) == dict(
        attempts=64, valid_calls=64, preferred_choices=64, stable_pairs=32
    )
    assert evaluate_signals(lambda options, flags: options[0])["stable_pairs"] == 16
    assert not evaluate_signals(lambda *args: "approve")["valid_calls"]
