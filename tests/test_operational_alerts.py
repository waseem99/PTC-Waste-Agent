from datetime import timedelta
import pytest
from sqlalchemy import text
from backend.intelligence import targets
from backend.intake.replay import rehearsal
from test_intelligence import db, EQ, A, B, MAN, OP, evaluate  # noqa: F401


from test_dashboard import client  # noqa: F401
from test_intelligence import REVIEW
from backend.intelligence.cases import command
from backend.intelligence import operational as op


def test_scope_review_and_idempotency(db):  # noqa: F811
    targets.publish_target(db, MAN, EQ, "stop_count", 0, A, critical=1)
    targets.publish_target(db, MAN, EQ, "quality_defect_percent", 3, A, critical=8)

    def by_target():
        return {r["target_id"]: r for r in evaluate(db)}

    before = by_target()
    assert sorted(v["status"] for v in before.values()) == ["breach", "suppressed"]
    with pytest.raises(ValueError):
        targets.review_sample(db, OP, EQ, A, B, 200, 20)
    targets.review_sample(db, MAN, EQ, A, B, 200, 20)
    after = by_target()
    assert {r["severity"] for r in after.values()} == {"critical", "warning"}
    assert len({r["case_id"] for r in after.values()}) == 2
    assert by_target() == after
    with db.connect() as conn:
        assert (
            conn.scalar(
                text(
                    "SELECT COUNT(*) FROM audit_events WHERE event_type='specialist_alert'"
                )
            )
            == 2
        )
    assert all(
        r["status"] == "suppressed"
        for r in evaluate(db, clock=B - timedelta(seconds=1))
    )


def test_native_quarters():
    row = rehearsal("complete", 15)["lines"]["DEMO-03"]
    assert len(row["quarters"]) == 12
    assert row["waste"] == rehearsal("complete")["lines"]["DEMO-03"]["waste"]
    assert row["stops"]["overall"]["stops"] == 1


def test_limits():
    for metric, low, high in (
        (op.STOP, 0.1, 1),
        (op.QUALITY, 6, 6),
        (op.QUALITY, 1, 101),
    ):
        with pytest.raises(ValueError):
            op.limits(metric, low, high)
    assert op.classify(op.QUALITY, 4, 100, 4, 6)["status"] == "within_target"
    assert op.classify(op.QUALITY, 6, 100, 4, 6)["severity"] == "warning"
    assert op.classify(op.QUALITY, 0, 0, 4, 6)["status"] == "suppressed"
    assert op.classify(op.STOP, 1, 1, 0, 1)["severity"] == "warning"
    assert op.classify(op.STOP, 2, 1, 0, 1)["severity"] == "critical"


def test_intake_signals(client):  # noqa: F811
    path = "/api/v1/studio/intake"
    for q in ("minutes=30", "machine=wrong", "stop_critical=0", "quality_warning=8"):
        assert client.get(path + "?" + q).status_code == 422
    for mode in ("missing", "persistent", "complete"):
        result = client.get(path + "?minutes=15&scenario=" + mode).json()
        review = result["signals"]
        alerts = review["notifications"]
        assert len(review["windows"]) == 12 and len({n["key"] for n in alerts}) == len(
            alerts
        )
        assert {n["agent"] for n in alerts} == {"Forge", "Sentinel"}
        assert [n["start"][11:16] for n in alerts if n["agent"] == "Forge"] == [
            "10:45",
            "11:00",
        ]
        if mode == "missing":
            assert any(
                t["status"] == "suppressed"
                for w in review["windows"]
                for t in w["checks"]
            )
        if mode == "persistent":
            assert any(n["followup"] == "Reinvestigate" for n in alerts)


@pytest.mark.parametrize("first,passed", [(4, True), (7, False)])
def test_stop_requires_two_consecutive_windows_and_review(db, first, passed):  # noqa: F811
    from backend.main import create_app
    from fastapi.testclient import TestClient

    targets.publish_target(db, MAN, EQ, op.STOP, 0, A, critical=1)

    def hour(i):
        return evaluate(db, A + timedelta(hours=i), A + timedelta(hours=i + 1))[0]

    case = hour(3)["case_id"]
    command(db, MAN, case, 1, "a", "assign", owner=OP.actor)
    command(db, OP, case, 2, "b", "start")
    command(
        db,
        OP,
        case,
        3,
        "c",
        "record_action",
        note="Simulated response",
        effective_at=A + timedelta(hours=first),
    )
    command(db, OP, case, 4, "d", "submit_review")
    with TestClient(create_app(str(db.url), "no-ui")) as api:

        def candidates():
            return api.get("/api/v1/cases/" + case).json()["verification_candidates"]

        hour(first)
        assert candidates() == []
        hour(first + 1)
        (verified,) = candidates()
        assert verified["passed"] is passed and len(verified["evaluations"]) == 2
        ref = verified["report_id"]
        with pytest.raises(ValueError):
            command(db, OP, case, 5, "x", "approve", note="Self", evidence_ref=ref)
        command(
            db,
            REVIEW,
            case,
            5,
            "e",
            "approve",
            note="Independent check",
            evidence_ref=ref,
        )
        assert api.get("/api/v1/cases/" + case).json()["case"]["status"] == (
            "closed" if passed else "investigating"
        )
        assert (
            api.get("/api/v1/cases/" + case).json()["verifications"][0]["passed"]
            is passed
        )


def test_configuration_and_handoff(db):  # noqa: F811
    from backend.intelligence import admin
    from backend.agents.service import advance

    values = dict(
        metric=op.QUALITY, threshold=4, critical=8, effective_from=A.isoformat()
    )
    key = admin.draft(db, MAN, EQ, "target", values)
    admin.publish(db, MAN, EQ, key)
    assert admin.listing(db, MAN, EQ)["targets"][0]["critical"] == "8"
    targets.review_sample(db, MAN, EQ, A, B, 200, 20)
    with pytest.raises(ValueError):
        targets.review_sample(db, MAN, EQ, A, B, 201, 20)
    cid = evaluate(db)[0]["case_id"]
    command(db, MAN, cid, 1, "a", "assign", owner=OP.actor)
    command(db, OP, cid, 2, "b", "start")
    session = advance(
        db,
        OP,
        cid,
        expected_version=0,
        expected_case_version=3,
        command_key="open",
        operation="start",
    )
    assert session["messages"][1]["metadata"]["specialist"] == "Sentinel"
