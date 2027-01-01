import json
from io import BytesIO
from openpyxl import Workbook
import pytest

from backend.reference.catalog import parse, evaluate, select, benchmark
from backend.ingestion.native_review import ReviewError

POLICY = {"machines": ["Line1", "Line2"], "aliases": {"indicatorr": "Indicator"}}
ORIGIN = "https://test.invalid"
HEAD = {
    "origin": ORIGIN,
    "X-Review-Identity": "one",
    "X-Review-Gate": "test-only",
    "X-Review-Intent": "review",
}


def sample(change=None):
    w = Workbook()
    s = w.active
    s.append(
        [
            "Action ID",
            "Machines",
            "Defect Family",
            "Component",
            "Potential Root Cause",
            "Technical Inspection",
            "Standard CL - CIL",
            "Corrective Action",
        ]
    )
    for i, (ch, unit, limit) in enumerate(
        [
            (1, "Indicator", "1 - 3 mm"),
            (1, "Dial", "2 bar"),
            (2, "Indicatorr", "1 - 3 mm"),
            (2, "Dial", "2 bar"),
        ],
        1,
    ):
        s.append(
            [
                1 if i == 1 else f"=A{i}+1",
                "Line1/Line2",
                f"Channel {ch} Sample issue",
                unit,
                "Possible sample discrepancy",
                "Review sample reference",
                limit,
                "Training record only",
            ]
        )
    if change:
        change(s)
    out = BytesIO()
    w.save(out)
    return out.getvalue()


def test_scope():
    book = parse(sample(), POLICY)
    assert len(book["rows"]) == 4 and benchmark(book)["routes"] == 8
    r = select(book, "Line2", 1, "sample issue")
    assert [v["id"] for v in r] == [1, 2]
    assert not select(book, "Line3", 1, "Sample issue")
    assert not select(book, "Line1", 1, "Sample")
    assert not select(book, "Line2", 3, "Sample issue")
    assert evaluate(r[0]["rule"], "1", "mm") == "standard"
    assert evaluate(r[0]["rule"], "3.01", "mm") == "deviation"
    assert evaluate(r[0]["rule"], "3", "bar") == "unknown"
    assert evaluate(r[1]["rule"], "2.1", "bar") == "review"
    for formula in ["=A1+1", "=SUM(1,2)", "=A2+2", 1]:
        with pytest.raises(ReviewError):
            parse(sample(lambda s: s.__setitem__("A3", formula)), POLICY)


def test_rules_and_collisions():
    from backend.reference.catalog import standard, unique

    for text, value, u, result in [
        ("11-12 Degree Celsius", "11", "°C", "standard"),
        ("after every 35 mins", "35", "min", "due"),
        ("Replace after 50 Running Hours", "49", "running h", "not due"),
        ("Measured target 1.2%", "1.3", "%", "review"),
        ("Visual", "standard", "", "standard"),
        ("unknown 45", "1", "", "unknown"),
    ]:
        assert evaluate(standard(text), value, u) == result

    def repeat(s):
        s.append([5, *[c.value for c in s[2][1:]]])

    b = parse(sample(repeat), POLICY)
    r = select(b, "Line1", 1, "Sample issue")
    assert len(r) == 3 and len(list(unique(r))) == 2
    assert any("duplicate" in x for x in r[0]["flags"])
    for key, val in [
        ("D2", "=A1+1"),
        ("B4", "Other"),
        ("C3", "Channel 9 Sample"),
        ("G3", "5 mm - 1 mm"),
    ]:
        with pytest.raises(ReviewError):
            parse(sample(lambda s: s.__setitem__(key, val)), POLICY)


def test_review_flow(tmp_path):
    import base64
    import uuid
    import sqlite3
    from fastapi.testclient import TestClient
    from backend.reference.service import create, initial

    path = tmp_path / "side.db"
    prefix = "/api/v1/reference/"
    app = create(path, POLICY, "test-only", ORIGIN, {"one": "A", "two": "B"})
    with sqlite3.connect(path) as db:
        initial(db, POLICY, sample())
    client = TestClient(app)
    other = HEAD | {"X-Review-Identity": "two"}
    assert client.get(prefix + "state").status_code == 403
    assert not client.get(
        prefix + "available", headers=HEAD | {"X-Review-Identity": "shared"}
    ).json()["enabled"]
    state = client.get(prefix + "state", headers=HEAD).json()
    rev = state["book"]["rev"]

    def change(op, head=HEAD, code=200, **extra):
        nonlocal state
        body = dict(op=op, token=str(uuid.uuid4()), version=state["version"]) | extra
        r = client.post(prefix + "change", headers=head, json=body)
        assert r.status_code == code, r.text
        if code == 200:
            state = r.json()
        return body

    change("begin", HEAD | {"origin": "https://other.invalid"}, 403)
    change("begin", HEAD | {"X-Review-Gate": "wrong"}, 403)
    change("begin", code=409, version=0)
    scope = dict(machine="Line1", channel=1, family="Sample issue", revision=rev)
    change("begin", code=422, row=4, **scope)
    op = change("begin", **scope)
    assert client.post(prefix + "change", headers=HEAD, json=op).json() == state
    assert client.post(prefix + "change", headers=other, json=op).status_code == 409
    focus = dict(case=state["cases"][0]["id"], revision=rev, row=1)

    def ask(q):
        return client.post(
            prefix + "question",
            headers=HEAD,
            json=dict(case=focus["case"], question=q, version=state["version"]),
        ).json()["kind"]

    assert ask("what is the standard?") == "reference"
    assert ask("Line 9 standard") == "hold"
    assert ask("What is the Dial standard?") == "hold"
    assert ask("channel 2 standard") == "hold"
    assert ask("what action for Line2") == "hold"
    assert ask("another cause?") == "next"
    assert ask("what action 4?") == "hold"
    change("check", other, 422, **focus, value="4", unit="mm")
    change("check", **focus, value="4", unit="mm")
    change("observe", **focus, value="missing")
    assert state["cases"][0]["status"] == "Awaiting evidence"
    change("verify", other, 422, **focus)
    change("observe", **focus, value="improved")
    change("verify", HEAD, 422, **focus)
    change("verify", other, **focus)
    assert state["cases"][0]["status"] == "Verified in rehearsal"
    change("return", **focus)
    assert state["cases"][0]["alternative"] == 2
    change("begin", **scope)
    key = state["cases"][0]["id"]
    change("check", case=key, revision=rev, row=1, value="1.5", unit="mm")
    assert state["cases"][0]["row"] == 2
    change("check", case=key, revision=rev, row=2, value="2.2", unit="bar")
    assert state["cases"][0]["status"] == "Escalated"
    new = sample(lambda s: s.__setitem__("D2", "Revised part"))
    change("stage", file=base64.b64encode(new).decode())
    assert state["draft"]["diff"]["changed"] == [1, 3]
    ref = state["draft"]["rev"]
    change("accept", code=422, revision=ref)
    change("accept", other, revision=ref)
    assert state["book"]["rev"] == ref and state["cases"][-1]["rev"] == rev
    assert state["cases"][-1]["current"]["part"] == "Indicator"
    with sqlite3.connect(path) as db:
        assert (
            db.execute("select count(*) from events").fetchone()[0] == state["version"]
        )


def test_two_readings_and_training_rates(tmp_path):
    import sqlite3
    import secrets
    from backend.reference.service import initial, init, read, move, Change
    from backend.reference.catalog import scenario, verdict

    db = sqlite3.connect(":memory:")
    init(db)
    initial(
        db,
        POLICY,
        sample(lambda s: s.__setitem__("F2", "Confirm both inner and outer readings")),
    )
    state = read(db)

    def act(op, **data):
        move(
            db,
            state,
            "named",
            Change(
                op=op,
                revision=state["rev"],
                token=secrets.token_hex(12),
                version=1,
                **data,
            ),
            POLICY,
        )

    for side, status in [("", "Escalated"), ("1.1", "Inspect"), ("4", "Deviation")]:
        act("begin", machine="Line1", channel=1, family="Sample issue")
        c = state["cases"][0]
        focus = dict(case=c["id"], row=1)
        act("check", **focus, value="2", outer=side, unit="mm")
        assert c["status"] == status
    data = [
        dict(production=100, sample=50, waste=10, defects=5),
        dict(production=100, sample=50, waste=5, defects=3),
        dict(production=40, sample=25, waste=5, defects=1),
    ]
    act("observe", **focus, value="custom", readings=data)
    assert c["status"] == "Reinvestigate"
    points = scenario("fake", "improved")
    points[1]["hour"] = 2
    assert verdict(points, True) == "Awaiting evidence"


@pytest.mark.parametrize("stream", ["normal", "persistent", "late"])
def test_guided_reports(tmp_path, stream):
    import sqlite3
    from contextlib import closing
    from backend.reference.service import Change, initial, init, move, read, tick, find

    path = tmp_path / "guided.db"
    with closing(sqlite3.connect(path)) as db, db:
        init(db)
        initial(db, POLICY, sample())
        state = read(db)

        def send(op, actor="A", **data):
            move(
                db,
                state,
                actor,
                Change(
                    op=op,
                    token="test-guided-change",
                    version=state["version"],
                    revision=state["rev"],
                    **data,
                ),
                POLICY,
            )

        send(
            "begin",
            machine="Line1",
            channel=1,
            family="Sample issue",
            focus="waste",
            stream=stream,
        )
        case = state["cases"][0]
        key = dict(case=case["id"], row=1)
        with pytest.raises(ReviewError):
            send("complete", **key)
        send("check", value="5", unit="mm", **key)
        with pytest.raises(ReviewError):
            send("observe", value="improved", **key)
        send("complete", value="2", unit="mm", **key)
        assert case["status"] == "Awaiting evidence" and len(case["points"]) == 1
        due = case["due"]
        db.execute("update current set data=?", (json.dumps(state),))
        db.commit()
        for instant in [due - 1, due, due]:
            tick(path, instant)
        state = read(db)
        c = find(state, case["id"])
        if stream == "persistent":
            assert c["row"] == 2 and c["status"] == "Inspect" and c["excluded"] == [1]
            assert c["journal"][-1]["point"]["minute"] == 15
            return
        if stream == "late":
            assert c["missing"] and len(c["points"]) == 1
            tick(path, due + 99)
            assert read(db) == state
            send("recover", **key)
            db.execute("update current set data=?", (json.dumps(state),))
            db.commit()
            tick(path, c["due"])
            state = read(db)
            c = find(state, case["id"])
        assert len(c["points"]) == 2 and c["status"] == "Awaiting evidence"
        tick(path, c["due"])
        state = read(db)
        c = find(state, case["id"])
        assert c["status"] == "Independent review required"
        assert [p["minute"] for p in c["points"]] == [0, 15, 30]
        with pytest.raises(ReviewError):
            send("verify", **key)
        # A legacy completion without a saved recheck, or swapped report
        # evidence, cannot be signed off by a second reviewer.
        entry = c["journal"][2]
        proof = entry.pop("correction")
        with pytest.raises(ReviewError, match="unverified_correction"):
            send("verify", "B", **key)
        entry["correction"] = proof
        point = c["points"][1]
        saved = point["report"]
        point["report"] = "other-case"
        with pytest.raises(ReviewError, match="unverified_correction"):
            send("verify", "B", **key)
        point["report"] = saved
        send("verify", "B", **key)
        assert c["status"] == "Verified in rehearsal"
        send("return", **key)
        assert c["status"] == "Inspect" and c["row"] == 2


@pytest.mark.parametrize(
    "limit,paired,unit,before,after,rejected",
    [
        ("1 - 3 mm", False, "mm", ("5", ""), ("3", ""), [("3.000001", ""), ("1", "2")]),
        (
            "1 - 3 mm",
            True,
            "mm",
            ("1", "5"),
            ("1", "3"),
            [("1", ""), ("2", "4"), ("0", "2")],
        ),
        (
            "Every 35 mins",
            False,
            "min",
            ("35", ""),
            ("0", ""),
            [("35", ""), ("36", "")],
        ),
        (
            "Visual",
            False,
            "",
            ("deviation", ""),
            ("standard", ""),
            [("deviation", ""), ("yes", "")],
        ),
    ],
)
def test_revised_reading(tmp_path, limit, paired, unit, before, after, rejected):
    import base64
    import sqlite3
    import uuid
    from contextlib import closing
    from fastapi.testclient import TestClient
    from backend.reference.service import create, initial, read, tick

    def fixture(sheet):
        sheet["G2"] = limit
        if paired:
            sheet["F2"] = "Check inner and outer"

    path = tmp_path / "recheck.db"
    prefix = "/api/v1/reference/"
    client = TestClient(
        create(path, POLICY, "test-only", ORIGIN, {"one": "A", "two": "B"})
    )
    other = HEAD | {"X-Review-Identity": "two"}
    with closing(sqlite3.connect(path)) as db:
        initial(db, POLICY, sample(fixture))

        def snapshot():
            return client.get(prefix + "state", headers=HEAD).json()

        def post(op, code=200, headers=HEAD, **data):
            body = (
                dict(op=op, token=uuid.uuid4().hex, version=read(db)["version"]) | data
            )
            response = client.post(prefix + "change", headers=headers, json=body)
            assert response.status_code == code, (body, response.status_code)
            return body

        rev = snapshot()["book"]["rev"]
        post(
            "begin",
            machine="Line1",
            channel=1,
            family="Sample issue",
            focus="quality",
            revision=rev,
        )
        scope = dict(case=snapshot()["cases"][0]["id"], row=1, revision=rev)
        post("check", **scope, value=before[0], outer=before[1], unit=unit)
        # A newer book changes both the standard and the action.
        post(
            "stage",
            file=base64.b64encode(
                sample(lambda s: s.__setitem__("H2", "Different action"))
            ).decode(),
        )
        post("accept", headers=other, revision=snapshot()["draft"]["rev"])
        original = snapshot()
        assert original["cases"][0]["status"] == "Deviation"
        valid = scope | dict(value=after[0], outer=after[1], unit=unit)
        post("complete", 422, **scope)
        for value, outer in rejected + [("NaN", ""), ("", ""), ("-1", ""), ("1e1", "")]:
            post("complete", 422, **scope, value=value, outer=outer, unit=unit)
        for bad in [
            dict(unit="bar"),
            dict(row=2),
            dict(revision=original["book"]["rev"]),
            dict(action="forged"),
            dict(actor="B"),
            dict(readings=[dict(production=10, sample=10, waste=1, defects=1)]),
        ]:
            post("complete", 422, **(valid | bad))
        post("complete", 422, other, **valid)
        post("complete", 409, version=1, **valid)
        assert snapshot() == original
        accepted = post("complete", **valid)
        post(**accepted)
        post(**(accepted | dict(value="changed")), code=409)
        post("complete", 422, **valid)
        saved = snapshot()["cases"][0]
        assert saved["status"] == "Awaiting evidence" and len(saved["points"]) == 1
        entry = saved["journal"][-1]
        assert entry["actor"] == "A" and entry["row"] == 1 and entry["op"] == "complete"
        proof = entry["correction"]
        assert proof["rev"] == rev and proof["action"] == "Training record only"
        assert proof["reference"] == limit and proof["part"] == "Indicator"
        for label, pair in [("before", before), ("after", after)]:
            reading = proof[label]
            assert reading["unit"] == unit
            if paired:
                assert (reading["inner"], reading["outer"]) == pair
            else:
                assert reading["value"] == pair[0]
        assert proof["after"]["result"] in ("standard", "not due")
        rows = db.execute(
            "select actor,stamp,observation from events where operation='complete'"
        ).fetchall()
        assert len(rows) == 1 and rows[0][:2] == ("A", entry["stamp"])
        assert json.loads(rows[0][2]) == entry
        tick(path, saved["due"])
        tick(path, read(db)["cases"][0]["due"])
        post("verify", 422, **scope)
        post("verify", headers=other, **scope)
        post("return", **scope)
        reopened = snapshot()["cases"][0]
        assert reopened["row"] == 2 and reopened["points"] == []
        assert reopened["journal"][2] == entry
        assert [e["op"] for e in reopened["journal"][2:]] == [
            "complete",
            "report",
            "report",
            "verify",
            "return",
        ]
        assert [e["point"]["waste"] for e in reopened["journal"] if e["point"]] == [
            14,
            6,
            5,
        ]
