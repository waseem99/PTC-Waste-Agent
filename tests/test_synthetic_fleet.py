"""Exercise the packaged entry point on disposable SQLite, including restarts."""
import subprocess
import sys

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from backend.ingestion.history import seed_history
from backend.main import create_app
from backend.seed import seed


@pytest.fixture
def demo(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'four.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("APP_MODE", "synthetic")
    for key in ("DEMO_WRITE_ENABLED", "DEMO_HISTORY_ENABLED", "DEMO_MACHINE_PREFIX"):
        monkeypatch.delenv(key, raising=False)
    command.upgrade(Config("alembic.ini"), "head")
    with TestClient(create_app(url, "no-ui")) as client:
        yield client


def boot():
    subprocess.run([sys.executable, "-m", "backend.seed"], check=True)


def test_four_machines_restart_and_filter(demo, monkeypatch):
    boot()
    boot()
    with pytest.raises(RuntimeError, match="separate synthetic volume"):
        seed_history()
    assert demo.get("/api/v1/demo-summary").json()["counts"] == {
        "equipment": 4, "quality_observations": 256, "waste_reports": 64, "machine_intervals": 12}
    assert demo.get("/api/v1/workspace").json()["write_enabled"] is False
    monkeypatch.setenv("DEMO_MACHINE_PREFIX", "LINE")
    machines = demo.get("/api/v1/equipment").json()
    assert [m["name"] for m in machines] == ["LINE1", "LINE2", "LINE3", "LINE4"]
    seen = set()
    for i, (production, waste) in enumerate([(1500, 70), (1800, 54), (2000, 110), (2400, 60)], 1):
        m = machines[i - 1]
        assert m["id"] == m["code"] == f"DEMO-{i:02d}"
        params = dict(equipment_id=m["id"], start=m["first_report"], end=m["last_report"])
        k = demo.get("/api/v1/kpis", params=params).json()
        q = demo.get("/api/v1/quality", params=params).json()
        assert k["equipment_id"] == q["equipment_id"] == m["id"]
        assert k["complete"] and len(k["reports"]) == 16
        assert (k["production"], k["waste"]) == (production, waste)
        assert q["quality"]["observations"] == 64
        assert float(q["machine"]["mtbf_hours"]) == (15.833333 if i == 1 else 16 - i / 4)
        sources = k["source_ids"] + q["quality"]["source_ids"] + q["machine"]["source_ids"]
        assert len(set(sources)) == 3 and seen.isdisjoint(sources)
        seen.update(sources)
        params["end"] = "2020-01-01T00:15:00Z"
        assert demo.get("/api/v1/quality", params=params).json()["quality"]["observations"] == 1
        params["end"] = "2020-01-01T01:00:00Z"
        assert len(demo.get("/api/v1/kpis", params=params).json()["reports"]) == 1
    monkeypatch.setenv("DEMO_MACHINE_PREFIX", "<script>")
    assert demo.get("/api/v1/equipment").json()[0]["name"] == "Machine 1"


def test_legacy_volume_cannot_mix_with_fleet(demo):
    seed()
    with pytest.raises(subprocess.CalledProcessError):
        boot()
    assert demo.get("/api/v1/demo-summary").json()["counts"]["equipment"] == 1


def test_fleet_investigations_and_restarts(demo, monkeypatch):
    seed(profile="fleet")
    headers = {"Origin": "http://127.0.0.1:8000", "X-Demo-Command": "synthetic-only"}
    cases, procedures = set(), set()
    for i, (threshold, breaches) in enumerate([(5, 6), (3, 6), (5, 14), (2.5, 12)], 1):
        eq = f"DEMO-0{i}"
        params = dict(equipment_id=eq, start="2020-01-01T00:00:00Z", end="2020-01-01T16:00:00Z")
        result = demo.get("/api/v1/evaluations", params=params).json()
        assert result["total"] == 16
        assert all(float(r["threshold"]) == threshold for r in result["items"])
        alerts = [r for r in result["items"] if r["status"] == "breach"]
        assert len(alerts) == breaches
        case = max(alerts, key=lambda r: r["starts_at"])["case_id"]
        cases.add(case)
        path = f"/api/v1/demo/cases/{case}"
        detail = f"/api/v1/cases/{case}"
        assert demo.get(detail).json()["case"]["equipment_id"] == eq
        monkeypatch.delenv("DEMO_WRITE_ENABLED", raising=False)
        scan = dict(equipment_id=eq)
        assert demo.post("/api/v1/demo/scan", headers=headers, json=scan).status_code == 403
        monkeypatch.setenv("DEMO_WRITE_ENABLED", "1")
        assert demo.post("/api/v1/demo/scan", headers=headers, json=scan).json()["breaches"] == breaches

        def command(role, version, operation, **extra):
            body = dict(role=role, expected_version=version, command_key=operation,
                        operation=operation, **extra)
            return demo.post(path + "/commands", headers=headers, json=body).raise_for_status().json()

        command("manager", 1, "assign", owner="demo-operator")
        command("operator", 2, "start")
        guidance = demo.get(detail + "/agent").json()
        defect = "D-A" if i % 2 else "D-B"
        answers = [("start", None), ("choose_defect", defect)]
        answers.extend([("answer", "yes")] * (2 if defect == "D-A" else 4))
        for n, (op, choice) in enumerate(answers):
            body = dict(role="operator", expected_version=guidance["version"], expected_case_version=3,
                        command_key=f"step-{n}", operation=op, choice=choice)
            guidance = demo.post(path + "/agent/commands", headers=headers, json=body).raise_for_status().json()
            if not n:
                assert {v["id"] for v in guidance["choices"]} == {"D-A", "D-B"}
        assert guidance["recommendation"] and guidance["procedure_id"]
        procedures.add(guidance["procedure_id"])
        command("operator", 3, "record_action", note=guidance["recommendation"])
        command("operator", 4, "submit_review")
        evidence, = demo.get(detail).json()["verification_candidates"]
        assert evidence["passed"]
        assert command("reviewer", 5, "approve", note="Checked", evidence_ref=evidence["report_id"])["status"] == "closed"
    assert len(cases) == len(procedures) == 4
    seed(profile="fleet")
    for case in cases:
        assert demo.get("/api/v1/cases/" + case).json()["case"]["status"] == "closed"
    for m in demo.get("/api/v1/equipment").json():
        result = demo.get("/api/v1/evaluations", params=dict(equipment_id=m["id"], start=m["first_report"], end=m["last_report"]))
        assert result.json()["total"] == 16


def test_quarter_hour_evidence(demo):
    seed(profile="fleet")
    query = dict(equipment_id="DEMO-04", start="2020-01-01T00:00:00Z", end="2020-01-01T01:00:00Z")
    response = demo.get("/api/v1/quality", params=dict(query, quarter_hours=True)).json()
    slots = response["quality"]["intervals"]
    assert [s["defects"] for s in slots] == [{"D-A":4},{"D-B":5},{"D-A":6},{"D-B":4}]
    assert "intervals" not in demo.get("/api/v1/quality", params=query).json()["quality"]
    query.update(quarter_hours=True, end="2020-01-01T16:15:00Z")
    assert demo.get("/api/v1/quality", params=query).json()["quality"]["intervals"][-1]["defects"] is None
    query.update(end="2020-01-02T16:15:00Z")
    assert demo.get("/api/v1/quality", params=query).status_code == 422
    query.update(end="2020-01-01T01:01:00Z")
    assert demo.get("/api/v1/quality", params=query).status_code == 422


def test_quarter_hours_preserve_zero_sum_and_gaps():
    from datetime import datetime, timedelta
    from backend.intelligence.quality import _quarter_hours
    a = datetime(2020, 1, 1)
    rows = [dict(observed_at=a+timedelta(minutes=m), defect_id=k, quantity=q)
            for m,k,q in [(0,"A",0),(15,"B",1),(29,"B",2),(15,"A",3)]]
    slots = _quarter_hours(a, a+timedelta(minutes=45), rows)
    assert [s["defects"] for s in slots] == [{"A":0},{"B":3,"A":3},None]


def test_independent_business_checks_reject_inconsistent_receipts(demo, monkeypatch):
    from copy import deepcopy
    from release import check_fleet
    seed(profile="fleet")
    cache = {}

    def read(route, **params):
        key = route, params.get("equipment_id")
        if key not in cache:
            cache[key] = demo.get("/api/v1/" + route, params=params).raise_for_status().json()
        return deepcopy(cache[key])

    monkeypatch.setattr(check_fleet, "read", read)
    receipt = check_fleet.check()
    assert len(receipt) == 4
    key = "DEMO-01"
    for route, path, bad in [
        ("kpis", ["waste_percent"], "4.5"),
        ("kpis", ["reports", 1, "computed_rate"], "4"),
        ("kpis", ["pareto", 0, "quantity"], 0),
        ("quality", ["machine", "mtbf_hours"], 16),
        ("quality", ["machine", "stop_windows", "hours", 11, "stops"], 0),
        ("quality", ["machine", "stop_windows", "overall", "stops"], 2),
        ("quality", ["machine", "planned_stop_hours"], 2),
        ("quality", ["quality", "intervals", 0, "start"], "2020-01-02T00:00:00Z"),
        ("evaluations", ["items", 0, "denominator"], 99),
        ("cases", ["items", 0, "starts_at"], "2020-01-01T23:00:00Z"),
    ]:
        obj = cache[route,key]
        for k in path[:-1]:
            obj = obj[k]
        prior = obj[path[-1]]
        obj[path[-1]] = bad
        with pytest.raises(ValueError):
            check_fleet.check()
        obj[path[-1]] = prior


def test_continuous_stop_per_hour_and_combined(demo):
    boot()
    for left, right, seconds, mtbf in [
        ("10:00","11:00",300,0.916667), ("11:00","12:00",300,0.916667),
        ("10:00","12:00",600,1.833333), ("10:55","11:05",600,None),
        ("10:00","10:55",0,None), ("11:05","12:00",0,None),
    ]:
        params = dict(equipment_id="DEMO-01", start=f"2020-01-01T{left}:00Z", end=f"2020-01-01T{right}:00Z")
        machine = demo.get("/api/v1/quality", params=params).json()["machine"]
        assert machine["failure_events"] == int(seconds > 0)
        assert machine["mtbf_hours"] == mtbf
        report = machine["stop_windows"]
        assert report["overall"]["unplanned_stop_seconds"] == seconds
        if seconds == 600:
            assert [(h["stops"],h["unplanned_stop_seconds"]) for h in report["hours"]] == [(1,300),(1,300)]
