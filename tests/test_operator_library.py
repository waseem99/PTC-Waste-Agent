import base64
from io import BytesIO
import os
from sqlalchemy import create_engine

import pytest
from alembic import command as migration
from alembic.config import Config
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from backend.agents.studio import current_pair, past, rank, sample, scope_book, template
from backend.ingestion.action_book import ReviewError, changes, parse_book
from backend.intelligence.common import RuleError
from backend.main import create_app
from backend.seed import seed


def edited(tab, cell, value):
    book = load_workbook(BytesIO(sample()))
    book[tab][cell] = value
    stream = BytesIO()
    book.save(stream)
    return stream.getvalue()


def test_distribution_and_diff():
    a = parse_book(sample())
    b = parse_book(edited("Technical Action Library", "F2", "Separate possible cause"))
    assert a["summary"]["actions"] == 4
    assert a["summary"]["reference_count"] == 100
    assert a["summary"]["executable"] == 0
    assert changes(a, b)["actions"]["changed"] == ["TEST-01"]
    assert not any(any(d.values()) for d in changes(a, a).values())


@pytest.mark.parametrize(
    "sheet,cell,value",
    [
        ("Technical Action Library", "A3", "TEST-01"),
        ("Defect Mapping", "H2", "MISSING"),
        ("Defect Mapping", "H2", "TEST-01, TEST-01"),
        ("Defect Mapping", "C2", 0),
        ("Defect Mapping", "F2", 30),
        ("Technical Action Library", "F2", "=1+1"),
        ("AI Closure Rules", "B2", None),
    ],
)
def test_bad_sheet(sheet, cell, value):
    with pytest.raises(ReviewError):
        parse_book(edited(sheet, cell, value))


EQ = "DEMO-03"
HEAD = {"Origin": "http://127.0.0.1:8000", "X-Demo-Command": "synthetic-only"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'console.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("APP_MODE", "synthetic")
    monkeypatch.setenv("DEMO_WRITE_ENABLED", "1")
    migration.upgrade(Config("alembic.ini"), "head")
    seed(url, profile="fleet")
    with TestClient(create_app(url)) as c:
        yield c


def get(c, role="manager"):
    return c.get("/api/v1/studio", params={"equipment_id": EQ, "role": role}).json()


def post(c, path, data, err=None):
    r = c.post("/api/v1/demo/" + path, headers=HEAD, json=data)
    if err:
        assert r.status_code >= 400 and r.json()["detail"]["code"] == err, r.text
    else:
        assert r.status_code == 200, r.text
    return r.json()


def stage(c):
    def upload(raw, error=None):
        return post(
            c,
            "studio/revisions",
            dict(
                role="manager",
                equipment_id=EQ,
                version=0,
                operation="stage",
                workbook=base64.b64encode(raw).decode(),
            ),
            error,
        )

    upload(
        edited("Technical Action Library", "H2", "Unreviewed instruction"),
        "synthetic_template_required",
    )
    data = edited("Defect Mapping", "H6", "TEST-01, TEST-02")
    assert upload(data) == upload(data)
    assert get(c, "operator")["revisions"] == []
    row = get(c)["revisions"][0]
    assert row["payload"]["delta"]["mappings"]["changed"]
    assert get(c)["edition"] == 0

    def transition(op, role="manager", err=None):
        return post(
            c,
            "studio/revisions",
            dict(
                operation=op,
                role=role,
                version=1,
                equipment_id=EQ,
                accept_removals=True,
                fingerprint=row["payload"]["fingerprint"],
            ),
            err,
        )

    transition("approve", "manager", "forbidden")
    transition("publish", err="invalid_transition")
    transition("approve", "reviewer")
    transition("publish")
    assert get(c)["edition"] == 1
    return transition


def test_library_lifecycle(client, monkeypatch):
    c = client
    assert (
        c.post(
            "/api/v1/demo/studio/revisions",
            json=dict(role="manager", equipment_id=EQ, operation="stage", version=0),
        ).status_code
        == 403
    )
    move = stage(c)
    move("withdraw")
    assert get(c)["book"] is None
    monkeypatch.setenv("DEMO_WRITE_ENABLED", "0")
    move("withdraw", err="demo_writes_disabled")


def test_diagnosis_and_independent_evidence(client, monkeypatch):
    c = client
    row = next(
        r
        for r in c.get("/api/v1/cases?equipment_id=" + EQ).json()["items"]
        if "T13:" in r["starts_at"]
    )
    case = row["id"]
    path = "cases/" + case + "/commands"

    def command(n, op, role="manager", err=None, **kwargs):
        return post(
            c,
            path,
            dict(
                role=role,
                operation=op,
                expected_version=n,
                command_key=op + str(n),
                **kwargs,
            ),
            err,
        )

    command(1, "assign", owner="demo-operator")
    command(2, "start")

    def step(n, op, err=None, role="operator", cv=3, **kwargs):
        return post(
            c,
            "studio/steps",
            dict(
                case_id=case,
                role=role,
                operation=op,
                case_version=cv,
                version=n,
                equipment_id=EQ,
                **kwargs,
            ),
            err,
        )

    step(0, "begin", "tag_evidence_required", tag="D-Z")
    step(0, "begin", "no_reviewed_path", tag="D-A", channel="2")
    assert step(0, "begin", tag="D-A") == step(0, "begin", tag="D-A")
    assert get(c)["runs"][case]["queue"][0]["id"] == "TEST-03"
    stage(c)
    step(1, "physical")
    step(2, "pause")
    step(3, "support", "invalid_transition", evidence="TEST")
    step(3, "continue")
    with monkeypatch.context() as m:
        m.setattr("backend.agents.adaptive.baseline_matches", lambda *args: False)
        assert get(c)["pulse"][case]["status"] == "changed"
        step(4, "exclude", "updated_evidence")
        step(4, "support", "updated_evidence", evidence="Sample")
    step(4, "exclude")
    assert get(c)["runs"][case]["trail"][-1]["action"] == "TEST-03"
    step(4, "pause", "version_conflict")
    command(3, "record_action", err="confirm_evidence_first", note="Review")
    step(5, "observe", "new_observation_required", event="Restart")
    step(5, "observe", "unrecognized_event", event="Other", evidence="Test")
    step(5, "observe", event="Restart", evidence="Sample reference")

    def handover():
        return c.get(
            "/api/v1/studio/shift",
            params=dict(equipment_id=EQ, role="operator", end="2020-01-01T16:00:00Z"),
        ).json()["memory"]

    run = get(c)["runs"][case]
    saved = next(r for r in handover()["pending"] if r["case_id"] == case)
    assert saved["phase"] == run["phase"] and saved["excluded"] == run["index"]
    assert [q["id"] for q in run["queue"]][:2] == ["TEST-03", "TEST-02"]
    assert run["trail"][-1]["event"] == "Restart"
    step(6, "support", evidence="Sample checked")
    assert get(c)["runs"][case]["scope"]["edition"] == 0
    command(3, "record_action", note="Review")
    command(4, "submit_review")
    rid = c.get("/api/v1/cases/" + case).json()["verification_candidates"][0][
        "report_id"
    ]

    def approve(err=None):
        return command(
            5, "approve", "reviewer", err, note="Evidence reviewed", evidence_ref=rid
        )

    approve("independent_quality_review_required")
    step(
        7, "attest", "independent_quality_review_required", "reviewer", 5, report_id=rid
    )
    step(
        7,
        "attest",
        role="reviewer",
        cv=5,
        report_id=rid,
        quality_pass=True,
        same_scope=True,
    )
    assert approve()["status"] == "closed"

    def watch(periods):
        monkeypatch.setenv("DEMO_WATCH_PERIODS", str(periods))
        data = c.get("/api/v1/studio/activity", params={"role": "manager"}).json()
        return data["lines"][EQ]["watch"]

    assert watch(2)["sustained"] == 1
    assert watch(3)["waiting"] == 1
    effect = get(c)["effects"][case]
    assert effect["action"] == "TEST-02"
    memory = handover()
    assert all(r["case_id"] != case for r in memory["pending"])
    score = next(r for r in memory["scores"] if r["action"] == "TEST-02")
    assert score["reviewed"] == 1 and score["score"] is None
    assert effect["units"] == round(
        effect["before_waste"] * effect["production"] / effect["before_production"]
        - effect["waste"],
        3,
    )
    state = get(c)["runs"][case]
    assert len(state["reports"]) == 2
    engine = create_engine(os.environ["DATABASE_URL"])
    try:
        with engine.connect() as conn:
            assert current_pair(conn, state)
            assert not current_pair(conn, dict(state, reports=[rid, "superseded"]))
    finally:
        engine.dispose()


def test_history_excludes_stale_or_different_context():
    scope = dict(edition=1, sku="Sample A", channel="1", tag="D-A")
    run = dict(
        phase="attested", scope=scope, report="r", queue=[dict(id="TEST-02")], index=0
    )
    record = dict(
        case_id="c",
        case_status="closed",
        decision="approve",
        passed=True,
        change_pp=-1,
        comparable=True,
        post_source_current=True,
        baseline_source_current=True,
        report_id="r",
    )
    assert past([record, record], {"c": run}, scope) == {"TEST-02": 1}
    assert past([record], {"c": run}, dict(scope, channel="2")) == {}
    assert past([dict(record, baseline_source_current=False)], {"c": run}, scope) == {}
    lib = scope_book(template(), EQ)
    assert rank(lib, "D-A", "1", set(), "Restart", {})[0]["id"] == "TEST-02"
    with pytest.raises(RuleError):
        rank(lib, "D-A", "1", set(), "unmapped", {})


@pytest.mark.parametrize("reason", ["Contamination", "Damage", "Unconfirmed"])
def test_referral_and_withdrawal_stop_guidance(client, reason):
    move = stage(client)
    row = next(
        r
        for r in client.get("/api/v1/cases?equipment_id=" + EQ).json()["items"]
        if "T13:" in r["starts_at"]
    )
    case = row["id"]
    path = "cases/" + case + "/commands"
    for n, op in enumerate(["assign", "start"], 1):
        post(
            client,
            path,
            dict(
                role="manager",
                operation=op,
                expected_version=n,
                command_key="test-" + op,
                **({"owner": "demo-operator"} if n == 1 else {}),
            ),
        )

    def step(n, op, err=None, **kwargs):
        return post(
            client,
            "studio/steps",
            dict(
                case_id=case,
                role="operator",
                operation=op,
                case_version=3,
                version=n,
                equipment_id=EQ,
                **kwargs,
            ),
            err,
        )

    step(0, "begin", "version_conflict", tag="D-A")
    step(0, "begin", tag="D-A", edition=1)
    step(1, "refer", reason=reason)
    step(2, "support", "invalid_transition", evidence="TEST")
    post(
        client,
        path,
        dict(
            role="manager",
            operation="record_action",
            expected_version=3,
            command_key="forbidden-action",
            note="test",
        ),
        "confirm_evidence_first",
    )
    move("withdraw")
    assert get(client)["runs"][case]["pinned"] is None
    assert get(client)["pulse"][case]["status"] == "withdrawn"
    step(2, "physical", "withdrawn_guidance")


def test_revision_matrix_and_removal():
    from backend.agents.studio import rehearse

    lib = scope_book(template(), EQ)
    assert rehearse(lib, lib)["scenarios"] == 16
    subset = {**lib, "mappings": dict(list(lib["mappings"].items())[:1])}
    assert len(rehearse(subset, lib)["removed"]) == 4
    with pytest.raises(RuleError):
        rehearse(dict(lib, actions={}), lib)


def test_stale_approval_and_removal_review(client):
    def upload(raw):
        return post(
            client,
            "studio/revisions",
            dict(
                operation="stage",
                role="manager",
                equipment_id=EQ,
                version=0,
                workbook=base64.b64encode(raw).decode(),
            ),
        )

    def review(version, operation="approve", err=None, ack=False):
        row = next(r for r in get(client)["revisions"] if r["version"] == version)
        return post(
            client,
            "studio/revisions",
            dict(
                operation=operation,
                role="manager" if operation == "publish" else "reviewer",
                equipment_id=EQ,
                version=version,
                fingerprint=row["payload"]["fingerprint"],
                accept_removals=ack,
            ),
            err,
        )

    upload(edited("Defect Mapping", "H6", "TEST-02"))
    upload(sample(True))
    review(1, err="review_removals")
    review(2)
    review(2, "publish")
    review(1, err="version_conflict", ack=True)
    review(1, "reject")
    assert get(client)["edition"] == 2


def test_guided_review(client):
    c = client
    raw = c.get("/api/v1/studio/sample.xlsx?guided=true").content
    post(
        c,
        "studio/revisions",
        dict(
            role="manager",
            equipment_id=EQ,
            version=0,
            operation="stage",
            workbook=base64.b64encode(raw).decode(),
        ),
    )
    proposal = get(c)["revisions"][0]["payload"]
    for role, op in [("reviewer", "approve"), ("manager", "publish")]:
        post(
            c,
            "studio/revisions",
            dict(
                role=role,
                operation=op,
                equipment_id=EQ,
                version=1,
                fingerprint=proposal["fingerprint"],
            ),
        )
    case = next(
        r["id"]
        for r in c.get("/api/v1/cases?equipment_id=" + EQ).json()["items"]
        if "T13:" in r["starts_at"]
    )

    def command(n, op, **kw):
        return post(
            c,
            "cases/" + case + "/commands",
            dict(
                role="manager",
                operation=op,
                expected_version=n,
                command_key="case-" + op,
                **kw,
            ),
        )

    command(1, "assign", owner="demo-operator")
    command(2, "start")

    def send(n, op, error=None, **kw):
        return post(
            c,
            "studio/steps",
            dict(
                role="operator",
                equipment_id=EQ,
                case_id=case,
                case_version=3,
                version=n,
                operation=op,
                **kw,
            ),
            error,
        )

    send(0, "begin", "handoff_changed", edition=1, tag="D-A", origin_report="stale")
    send(0, "begin", edition=1, tag="D-A", event="Restart")
    send(1, "physical")
    send(2, "support", "reading_required", evidence="Proof")
    send(2, "exclude", "reading_required")
    args = dict(component="Transfer", reading=95, evidence="A")
    send(2, "measure", "station_changed", **(args | {"component": "Intake"}))
    send(2, "measure", "reading_reference_required", **(args | {"evidence": " "}))
    assert send(2, "measure", **args) == send(2, "measure", **args)
    send(3, "measure", "explicit_correction_required", **args)
    send(3, "exclude", "reading_outside_band")
    send(3, "support", "reading_outside_band", evidence="Proof")
    send(3, "correct", "new_observation_required", **args)
    send(3, "correct", **(args | {"reading": 50, "evidence": "B"}))
    state = get(c)["runs"][case]
    assert (
        state["readings"]["Transfer"]["value"] == 50
        and state["trail"][-2]["reading"] == 95
    )
    assert state["decision"]["competing"] and state["decision"]["status"] == "compare"
    send(4, "support", "comparison_required", evidence="Proof")
    send(4, "exclude", "comparison_required")
    send(4, "support", evidence="Proof", comparison="Independent comparison A")
    command(3, "record_action", note="Evidence recorded")
    command(4, "submit_review")
    result = get(c)["pulse"][case]
    assert result["status"] == "review" and len(result["points"]) == 3
    assert result["points"][0]["report"] == state["baseline"][0]
    assert len(result["quality_check"]["counts"]) == 3
    assert result["quality_check"]["sources"]
    confirm = dict(
        role="reviewer",
        equipment_id=EQ,
        case_id=case,
        case_version=5,
        version=5,
        operation="attest",
        quality_pass=True,
        same_scope=True,
        report_id=result["points"][1]["report"],
    )
    post(c, "studio/steps", confirm, "review_reference_required")
    post(c, "studio/steps", confirm | dict(evidence="Attestation B"))
    assert get(c)["pulse"][case]["status"] == "decision"
    assert (
        c.get(
            "/api/v1/studio/pulse", params=dict(role="reviewer", equipment_id=EQ)
        ).json()["pulse"][case]["status"]
        == "decision"
    )


def test_limits_and_conflicts():
    from backend.agents.investigation import limits

    assert limits("Sample index 0-90") == [0, 90]
    for value in (
        "Sample index 50-50",
        "Sample index 80-20",
        "Sample index 20-105",
        "Adjust value",
    ):
        with pytest.raises(RuleError):
            limits(value)
