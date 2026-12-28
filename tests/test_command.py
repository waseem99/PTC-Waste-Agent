from datetime import datetime, timedelta
from backend.agents import command
from test_shift_supervisor import api, EQ  # noqa: F401

NOW = datetime(2026, 1, 2, 12)


def test_command_snapshot(api):  # noqa: F811
    url = "/api/v1/studio/team?role=manager"
    a = api.get(url).json()["command"]
    b = api.get(url).json()["command"]
    assert a == b and a["leaders"] == [EQ]
    assert a["lines"][EQ]["stage"] == "investigate"
    assert any(alert["kind"] == "critical" for alert in a["lines"][EQ]["alerts"])


def test_overdue():
    assert not command.overdue(NOW - timedelta(minutes=59), NOW)
    assert command.overdue(NOW - timedelta(hours=1), NOW)


def test_triage_and_ties():
    lines = {
        k: dict(
            state="critical",
            start="A",
            end="B",
            waste=6,
            production=100,
            decision=dict(
                hold=None,
                triggers=["rise", "critical"],
                outlook=dict(critical=dict(hours=0), warning=dict(hours=0)),
                step="Check",
            ),
        )
        for k in "ab"
    }
    work = {k: command.summarize(v, []) for k, v in lines.items()}
    assert command.priority(lines, work, True)[0] == ["a", "b"]
    assert command.priority(lines, work, False)[0] == []
    assert [a["kind"] for a in work["a"]["alerts"]] == ["critical", "rise"]
    work["b"]["alerts"].append(dict(kind="escalate"))
    assert command.priority(lines, work, True)[0] == ["b"]
    assert command.summarize(dict(state="unknown"), [])["stage"] == "hold"


def test_decision_matrix():
    for status in (
        "review",
        "verified",
        "wait",
        "reassess",
        "changed",
        "withdrawn",
        "recurrence",
        "decision",
        "submit",
    ):
        for q in ("pending", "lower", "increased", "not_sustained"):
            for n in range(4):
                for repeat in (True, False):
                    p = dict(
                        status=status,
                        case_status="closed"
                        if status == "verified"
                        else "awaiting_verification",
                        quality_check=dict(status=q),
                        recurring=repeat,
                        points=[{}] * n,
                    )
                    result = command.route(p)[0]
                    assert (result == "verified") == (
                        status == "verified" and q == "lower" and n == 3 and not repeat
                    )
                    if (
                        repeat
                        or q == "increased"
                        or status in ("changed", "withdrawn", "recurrence", "reassess")
                    ):
                        assert result == "escalate"
                    if result == "verify":
                        assert (
                            n == 3
                            and q == "lower"
                            and status in {"submit", "review", "decision"}
                        )


def test_saved_session_and_owner_filter(api, monkeypatch):  # noqa:F811
    from test_operator_library import post

    case = next(
        r["id"]
        for r in api.get("/api/v1/cases?equipment_id=" + EQ).json()["items"]
        if "T13:" in r["starts_at"]
    )
    path = "cases/" + case + "/commands"

    def handover(role):
        r = api.get("/api/v1/studio/team?role=" + role)
        return r.json()["command"]["lines"][EQ]

    for i, op in enumerate(["assign", "start"], 1):
        post(
            api,
            path,
            dict(
                role="manager",
                operation=op,
                expected_version=i,
                command_key=op + "107",
                **({"owner": "demo-manager"} if i == 1 else {}),
            ),
        )
    post(
        api,
        "studio/steps",
        dict(
            role="manager",
            operation="begin",
            version=0,
            case_version=3,
            case_id=case,
            tag="D-A",
            equipment_id=EQ,
        ),
    )
    manager = handover("manager")
    active = next(t for t in manager["tasks"] if t["id"] == case)
    assert (
        active["stage"] == "escalate"
        and "recurrence" in active["step"]
        and not active["late"]
        and active["component"] == "Inspection"
    )
    assert case not in str(handover("operator"))
    now = datetime.fromisoformat(active["saved"][:-1]) + timedelta(hours=1)
    monkeypatch.setattr(command, "timestamp", lambda: now)
    later = handover("manager")
    assert sum(a["kind"] == "overdue" for a in later["alerts"]) == 1
    assert later == handover("manager")
    post(
        api,
        "studio/steps",
        dict(
            role="manager",
            operation="physical",
            version=1,
            case_version=3,
            case_id=case,
            equipment_id=EQ,
        ),
    )
    assert not any(a["kind"] == "overdue" for a in handover("manager")["alerts"])


def test_adaptive_evidence_guard(monkeypatch):
    scope = dict(edition=0, channel="1", sku="Sample A", tag="D-A")
    run = dict(
        scope=scope,
        version=1,
        phase="attested",
        index=0,
        queue=[dict(id="a")],
        report="r",
        pinned=dict(actions=dict(a=dict(component="Inspection", hypothesis="sample"))),
    )
    p = dict(
        version=1,
        action="a",
        status="verified",
        recurring=False,
        starts_at="2020",
        case_status="closed",
        quality_check={"status": "lower"},
    )
    outcome = dict(
        case_id="one",
        case_status="closed",
        decision="approve",
        passed=True,
        comparable=True,
        post_source_current=True,
        baseline_source_current=True,
        change_pp=-1,
        report_id="r",
    )
    runs = {"one": run}
    records = {"one": p}
    monkeypatch.setattr(command, "reviewed", lambda *args: (runs, records))
    monkeypatch.setattr(command.studio, "current_pair", lambda *args: True)

    def scores():
        return command.prior(None, EQ, None, None, None, scope, [outcome])

    assert scores() == {"a": 1}
    records["one"] = dict(p, quality_check={"status": "pending"})
    assert not scores()
    records["one"] = p
    for key in ["two", "three"]:
        runs[key] = run
        records[key] = dict(p, status="reassess")
    assert not scores()
    records["two"] = dict(p, status="recurrence")
    assert not scores()
