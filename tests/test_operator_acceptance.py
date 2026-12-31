"""Synthetic end-to-end operator acceptance. No tenant or model access."""

from datetime import datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from test_microsoft import (
    identity as signed_fixture,
    db as seeded_fixture,
    EQ,
    OUT,
    OP,
    REVIEW,
)
from backend.main import create_app
from backend.intelligence.targets import publish_target
from backend.intelligence.common import RuleError
from backend.agents import arrival

identity = signed_fixture
db = seeded_fixture
START = datetime(2020, 1, 1, tzinfo=timezone.utc)
END = START + timedelta(hours=16)
PATH = "/api/v1/verified/studio/"
ARGS = {"equipment_id": EQ, "end": END.isoformat()}


def enable(m):
    m.setenv("APP_MODE", "synthetic")
    m.setenv("AUTH_MODE", "verified")
    m.setenv("OPERATOR_REHEARSAL", "1")


def test_verified_console(db, identity, monkeypatch):
    verifier, token = identity
    enable(monkeypatch)
    with monkeypatch.context() as m:
        m.delenv("OPERATOR_REHEARSAL")
        with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as normal:
            assert (
                normal.get(
                    PATH + "shift", params=ARGS, headers={"Authorization": token()}
                ).status_code
                == 404
            )
    with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as c:
        url = PATH + "shift"
        headers = {"Authorization": token()}
        actor = {"Authorization": token(OP, "Waste.Operator")}
        assert c.get(url, params=ARGS).status_code == 401
        assert (
            c.get(
                url,
                params=ARGS,
                headers={"Authorization": token(OUT, "Waste.Operator")},
            ).status_code
            == 403
        )
        assert (
            c.get(url, params=ARGS | {"role": "manager"}, headers=actor).status_code
            == 422
        )
        resp = c.get(url, params=ARGS, headers=headers)
        assert resp.status_code == 200, resp.text
        s = resp.json()
        assert not s["model_available"] and s["equipment"] == EQ
        data = ARGS | dict(question="Compare stops and quality", snapshot=s["snapshot"])
        assert c.post(PATH + "investigate", headers=actor, json=data).status_code == 409
        assert (
            c.post(
                PATH + "investigate", headers=headers, json=data | {"role": "operator"}
            ).status_code
            == 422
        )
        assert c.post(PATH + "investigate", headers=headers, json=data).json()[
            "status"
        ] in ("rules", "hold")
        assert (
            c.get("/api/v1/studio/shift", params=ARGS, headers=headers).status_code
            == 404
        )
        assert c.post(PATH + "shift", json=ARGS, headers=headers).status_code == 405


def test_report_observer(db, identity, monkeypatch):
    verifier, token = identity
    enable(monkeypatch)
    publish_target(db[0], verifier.authenticate(token()), EQ, "waste_percent", 3, START)

    def poll(auth):
        return arrival.poll(db[0], verifier, auth, EQ, END)

    with pytest.raises(RuleError):
        poll(token())
    monkeypatch.setenv("OPERATOR_OBSERVER", "1")
    for wrong in (
        token(OP, "Waste.Operator"),
        token(OUT, "Waste.Operator"),
        token(REVIEW, "Waste.Reviewer"),
    ):
        with pytest.raises(RuleError):
            poll(wrong)
    result = poll(token())
    assert result["changed"] == 2 and result["breaches"] >= 1
    assert poll(token())["changed"] == 0


def later(db, waste, revision="1"):
    from backend.ingestion.runtime import ingest
    from backend.ingestion.synthetic import waste_workbook

    data = [
        dict(
            id="w-new",
            equipment=EQ,
            start=END.isoformat(),
            end=(END + timedelta(hours=8)).isoformat(),
            production=500,
            waste=waste,
            reported_rate=waste / 5,
            tags={"D-A": waste},
        )
    ]
    assert (
        ingest(
            db[0],
            kind="waste",
            external_key="synthetic-later",
            revision=revision,
            expected_previous=None if revision == "1" else "1",
            payload=waste_workbook(data),
            fmt="xlsx",
        ).status
        == "accepted"
    )


def test_offline_case_cycle(db, identity, monkeypatch):
    from sqlalchemy import text
    from backend.db import build_engine

    verifier, token = identity
    enable(monkeypatch)
    monkeypatch.setenv("OPERATOR_OBSERVER", "1")
    manager = token()
    operator = token(OP, "Waste.Operator")
    quality = token(REVIEW, "Waste.Reviewer")
    publish_target(db[0], verifier.authenticate(manager), EQ, "waste_percent", 3, START)

    def restart(time):
        engine = build_engine(db[1])
        try:
            return arrival.poll(engine, verifier, manager, EQ, time)
        finally:
            engine.dispose()

    def trace(event, **fields):
        import json

        print(
            "TRACE "
            + json.dumps(
                dict(time=datetime.now(timezone.utc).isoformat(), event=event, **fields)
            )
        )

    trace("initial ingestion and assessment", **restart(END))
    with db[0].connect() as conn:
        cid = conn.scalar(
            text("select case_id from target_evaluations order by starts_at limit 1")
        )
    assert cid
    url = "/api/v1/verified/cases/" + cid

    def send(who, v, op, code=200, **kwargs):
        body = dict(expected_version=v, command_key=f"{op}-{v}", operation=op, **kwargs)
        response = c.post(url + "/commands", headers={"Authorization": who}, json=body)
        assert response.status_code == code, response.text
        trace(
            op,
            expected_version=v,
            status=code,
            case=cid,
            state=response.json().get("status"),
        )
        return response.json()

    def check(v, passed):
        record = c.get(url, headers={"Authorization": quality}).json()
        assert record["case"]["status"] == "awaiting_verification"
        candidate = record["verification_candidates"][0]
        assert candidate["passed"] is passed
        data = dict(note="Synthetic review", evidence_ref=candidate["report_id"])
        send(operator, v, "approve", 403, **data)
        send(quality, v - 1, "approve", 409, **data)
        result = send(quality, v, "approve", **data)
        assert result["status"] == ("closed" if passed else "investigating")
        assert send(quality, v, "approve", **data) == result

    with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as c:

        def assigned():
            plan = c.get(
                PATH + "shift", params=ARGS, headers={"Authorization": operator}
            ).json()
            return [r["case_id"] for r in plan["memory"]["pending"] if r["case_id"]]

        assert not assigned()
        send(manager, 1, "assign", owner_oid=OP)
        assert assigned() == [cid]
        send(operator, 2, "start")
        send(
            operator,
            3,
            "record_action",
            note="Invented action",
            effective_at=(START + timedelta(hours=8)).isoformat(),
        )
        send(operator, 4, "submit_review")
    assert restart(END)["followups"] == 1
    with db[0].connect() as conn:
        assert "failed_review_required" in conn.scalar(
            text(
                "select payload from configuration_versions where kind='operator_arrival' and config_key like 'case/%'"
            )
        )
    with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as c:
        check(5, False)
        send(
            operator,
            6,
            "record_action",
            note="New invented action",
            effective_at=END.isoformat(),
        )
        send(operator, 7, "submit_review")
    assert restart(END)["followups"] == 1
    later(db, 5)
    trace("accepted new report", case=cid)
    last = END + timedelta(hours=8)
    result = restart(last)
    assert result["followups"] == 1 and result["held"] >= 1
    trace("post-action assessment", **result)
    retry = restart(last)
    trace("replay after restart", **retry)
    assert retry["changed"] == retry["followups"] == 0
    with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as c:
        check(8, True)


def test_replay_rollback_and_correction(db, identity, monkeypatch):
    from sqlalchemy import text

    verifier, token = identity
    enable(monkeypatch)
    monkeypatch.setenv("OPERATOR_OBSERVER", "1")
    publish_target(db[0], verifier.authenticate(token()), EQ, "waste_percent", 3, START)

    def run():
        return arrival.poll(db[0], verifier, token(), EQ, END + timedelta(hours=8))

    def records():
        with db[0].connect() as conn:
            return (
                conn.execute(
                    text("select case_id from target_evaluations order by starts_at")
                )
                .scalars()
                .all()
            )

    with monkeypatch.context() as m:

        def interrupt(*a, **kw):
            raise RuntimeError("simulated interruption")

        m.setattr(arrival, "record", interrupt)
        with pytest.raises(RuntimeError, match="interruption"):
            run()
    assert not records()
    run()
    later(db, 25)
    assert run()["changed"] == 1
    initial = records()[-1]
    assert initial
    later(db, 30, "2")
    assert run()["changed"] == 1
    assert records()[-2:] == [initial, initial]
    assert run()["changed"] == 0


def test_followup_exhaustion(monkeypatch):
    from qa.check_responses import ask
    from backend.agents import shift_model

    monkeypatch.setattr(shift_model, "azure_settings", lambda: None)
    prior = []
    for _ in range(6):
        response = ask("What should I check next?", prior)
        if response["status"] == "hold":
            assert "already" in response["summary"] or "reviewed" in response["summary"]
            break
        tools = [t["tool"] for t in response["checks"]]
        assert tools[0] not in prior
        prior = list(dict.fromkeys(tools + prior))
    else:
        pytest.fail("An exhausted review must explain the hold")


def test_observer_cli_and_profile_boundaries(db, identity, monkeypatch, capsys):
    import io
    import json
    import sys

    verifier, token = identity
    enable(monkeypatch)
    monkeypatch.setenv("OPERATOR_OBSERVER", "1")
    monkeypatch.setattr(arrival, "settings", lambda: (verifier, None))
    auth = token()
    monkeypatch.setattr(sys, "stdin", io.StringIO(auth + "\n"))
    args = ["arrival", "--equipment", EQ, "--as-of", END.isoformat()]
    monkeypatch.setattr(sys, "argv", args + ["--once"])
    arrival.main()
    captured = capsys.readouterr()
    assert auth not in captured.out + captured.err
    assert json.loads(captured.out)["held"] == 2
    monkeypatch.setattr(sys, "argv", args)
    with pytest.raises(SystemExit):
        arrival.main()
    for var, value in (
        ("AUTH_MODE", "demo"),
        ("APP_MODE", "private-dev"),
        ("PARTIAL_SCOPE_REVIEW_CONFIG", "fixture"),
        ("OPERATOR_REHEARSAL", "0"),
    ):
        with monkeypatch.context() as m:
            m.setenv(var, value)
            assert not arrival.enabled(db[0])
            with pytest.raises(RuleError, match="observer_disabled"):
                arrival.poll(db[0], verifier, auth, EQ, END)


def test_late_quality_completes_the_same_assessment(db, identity, monkeypatch):
    from backend.ingestion.fleet import records
    from backend.ingestion.synthetic import json_bytes, waste_workbook
    from backend.ingestion.runtime import ingest
    from sqlalchemy import text

    verifier, token = identity
    enable(monkeypatch)
    monkeypatch.setenv("OPERATOR_OBSERVER", "1")
    manager = token()
    publish_target(db[0], verifier.authenticate(manager), EQ, "waste_percent", 3, END)
    from backend.intelligence.common import write_tx, reflected

    with write_tx(db[0]) as conn:
        slots = reflected(conn, "schedules")["schedules"]
        for i in range(64):
            at = END.replace(tzinfo=None) + timedelta(minutes=15 * i)
            conn.execute(
                slots.insert().values(
                    id=f"slot-{i}",
                    equipment_id=EQ,
                    starts_at=at,
                    ends_at=at + timedelta(minutes=15),
                    kind="VI",
                )
            )
    data = records(EQ)

    def push(kind):
        items = data[kind]
        for row in items:
            for k in ("start", "end", "timestamp"):
                if k in row:
                    row[k] = (
                        datetime.fromisoformat(row[k]) + timedelta(hours=16)
                    ).isoformat()
        payload = waste_workbook(items) if kind == "waste" else json_bytes(items)
        result = ingest(
            db[0],
            kind=kind,
            external_key="synthetic-" + kind + "-next",
            revision="1",
            payload=payload,
            fmt="xlsx" if kind == "waste" else "json",
        )
        assert result.status == "accepted"

    def run():
        return arrival.poll(db[0], verifier, manager, EQ, END + timedelta(hours=24))

    push("waste")
    push("states")
    initial = run()
    assert initial["held"] >= 16
    push("quality")
    result = run()
    assert result["changed"] == 16 and result["held"] == 0, result
    with db[0].connect() as conn:
        assert conn.scalar(text("select count(*) from cases")) == 16
    assert run()["changed"] == 0
