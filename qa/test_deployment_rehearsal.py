"""Synthetic scale and persistence rehearsal against the frozen application."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from alembic import command as migration
from alembic.config import Config
from sqlalchemy import text

from backend.agents.service import advance, read
from backend.db import build_engine
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import json_bytes, waste_workbook
from backend.intelligence.advanced import analytics
from backend.intelligence.cases import Principal, command, read_case
from backend.intelligence.common import RuleError
from backend.intelligence.kpis import waste_kpis
from backend.intelligence.targets import evaluate_window, publish_target
from backend.seed import seed

START = datetime(2020, 1, 1, tzinfo=timezone.utc)
END = datetime(2020, 6, 1, tzinfo=timezone.utc)
MODULES = [f"SIM-L{line}-M{module}" for line in range(1, 5) for module in (1, 2)]
DEFECTS = [f"SIM-D{i:02}" for i in range(1, 16)]


@pytest.fixture
def db(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'rehearsal.db'}"
    monkeypatch.setenv("APP_MODE", "synthetic")
    monkeypatch.setenv("DATABASE_URL", url)
    migration.upgrade(Config("alembic.ini"), "head")
    engine = build_engine(url)
    yield engine, url
    engine.dispose()


def count(conn, table):
    return conn.execute(text("SELECT COUNT(*) FROM " + table)).scalar_one()


def test_eight_modules_five_months_all_defects_reconcile(db):
    engine, _ = db
    days = (END - START).days
    waste, quality, states = [], [], []
    with engine.begin() as conn:
        for code in MODULES:
            conn.execute(text("INSERT INTO equipment(id,code,name) VALUES (:c,:c,:c)"), {"c": code})
        for code in DEFECTS:
            conn.execute(text("INSERT INTO defects(id,code,name) VALUES (:c,:c,:c)"), {"c": code})
    for module in MODULES:
        for i in range(days):
            a = START + timedelta(days=i)
            b = a + timedelta(days=1)
            defect = DEFECTS[i % len(DEFECTS)]
            key = f"{module}-{i}"
            waste.append(dict(id=key, equipment=module, start=a.isoformat(), end=b.isoformat(),
                              production=1000, waste=40, reported_rate=4, tags={defect: 40}))
            quality.append(dict(id=key, equipment=module, defect=defect,
                                timestamp=(a + timedelta(hours=1)).isoformat(), quantity=40))
            for j, (left, right, state) in enumerate(((0, 10, "RUN"), (10, 11, "FAIL"),
                                                       (11, 23, "RUN"), (23, 24, "STOP"))):
                states.append(dict(id=f"{key}-{j}", equipment=module,
                                   start=(a + timedelta(hours=left)).isoformat(),
                                   end=(a + timedelta(hours=right)).isoformat(), state=state))
    for kind, rows, fmt in (("waste", waste, "xlsx"), ("quality", quality, "json"),
                            ("states", states, "json")):
        payload = waste_workbook(rows) if fmt == "xlsx" else json_bytes(rows)
        args = dict(kind=kind, external_key=f"scale-{kind}", revision="1", payload=payload, fmt=fmt)
        result = ingest(engine, **args)
        assert result.status == "accepted", result.diagnostics
        assert result.record_count == len(rows)
        assert ingest(engine, **args).status == "duplicate"
    with engine.connect() as conn:
        assert count(conn, "equipment") == 8
        assert count(conn, "defects") == 15
        assert count(conn, "source_heads") == 3
        assert count(conn, "waste_reports") == 8 * days
        assert count(conn, "quality_observations") == 8 * days
        assert count(conn, "machine_intervals") == 8 * days * 4
        assert conn.execute(text("SELECT COUNT(DISTINCT defect_id) FROM quality_observations")).scalar_one() == 15
    for module in MODULES:
        summary = waste_kpis(engine, module, START, END)
        assert summary["production"] == 1000 * days
        assert summary["waste"] == 40 * days
        assert summary["waste_percent"] == Decimal("4.000000")
        assert len(summary["pareto"]) == 15
        result = analytics(engine, module, START, END, 14, 20)
        assert len(result["points"]) == days and len(result["monthly"]) == 5
        assert len(result["forecast"]["projection"]) == 14
        assert all(month["machine"]["mtbf_hours"] == 22 for month in result["monthly"])
        assert all(month["quality"]["compliance_percent"] is None for month in result["monthly"])


def test_agent_restart_escalation_and_duplicate_command(db):
    engine, url = db
    seed(url)
    eq = "DEMO-01"
    manager = Principal("sim-manager", "manager", frozenset({eq}))
    operator = Principal("sim-operator", "operator", frozenset({eq}))
    a = START
    b = a + timedelta(hours=8)
    publish_target(engine, manager, eq, "defect_tag_percent", 2, a, defect_id="D-A")
    cid = evaluate_window(engine, manager, eq, a, b, as_of=b, max_age=timedelta(days=1))[0]["case_id"]
    command(engine, manager, cid, 1, "assign", "assign", owner=operator.actor)
    command(engine, operator, cid, 2, "start", "start")
    initial = advance(engine, operator, cid, expected_version=0, expected_case_version=3,
                      command_key="agent-start", operation="start")
    assert initial["state"] == "question"
    engine.dispose()
    reopened = build_engine(url)
    try:
        assert read(reopened, operator, cid) == initial
        with pytest.raises(RuleError, match="forbidden"):
            read(reopened, Principal("outside", "manager", frozenset()), cid)
        unknown = advance(reopened, operator, cid, expected_version=1, expected_case_version=3,
                          command_key="unknown", operation="ask", observation="Invented unknown question")
        assert unknown["state"] == "needs_human" and unknown["recommendation"] is None
        kwargs = dict(expected_version=2, expected_case_version=3, command_key="escalate",
                      operation="escalate", observation="Synthetic human review required")
        result = advance(reopened, operator, cid, **kwargs)
        assert result["state"] == "escalated"
        assert advance(reopened, operator, cid, **kwargs) == result
        assert read_case(reopened, operator, cid)["status"] == "escalated"
        with reopened.connect() as conn:
            assert count(conn, "agent_sessions") == 1
            assert count(conn, "corrective_actions") == 0
    finally:
        reopened.dispose()


def test_concurrent_ingestion_reads_and_agent_idempotency(db):
    from concurrent.futures import ThreadPoolExecutor

    engine, url = db
    seed(url)
    eq = "DEMO-01"
    a, b = START, START + timedelta(hours=8)
    manager = Principal("sim-manager", "manager", frozenset({eq}))
    operator = Principal("sim-operator", "operator", frozenset({eq}))
    publish_target(engine, manager, eq, "defect_tag_percent", 2, a, defect_id="D-A")
    cid = evaluate_window(engine, manager, eq, a, b, as_of=b, max_age=timedelta(days=1))[0]["case_id"]
    command(engine, manager, cid, 1, "assign", "assign", owner=operator.actor)
    command(engine, operator, cid, 2, "start", "start")
    c = START + timedelta(days=3)
    d = c + timedelta(hours=8)
    payload = waste_workbook([dict(id="concurrent-new", equipment=eq, start=c.isoformat(),
                                   end=d.isoformat(), production=100, waste=4,
                                   reported_rate=4, tags={"D-A": 4})])

    def replay():
        return ingest(engine, kind="waste", external_key="sim-concurrent", revision="1",
                      payload=payload, fmt="xlsx").status

    def read_kpi():
        return waste_kpis(engine, eq, a, b)["waste_percent"]

    def start_agent():
        return advance(engine, operator, cid, expected_version=0, expected_case_version=3,
                       command_key="same-command", operation="start")

    with ThreadPoolExecutor(max_workers=6) as pool:
        work = [pool.submit(fn) for fn in
                (replay, read_kpi, start_agent, replay, read_kpi, start_agent)]
        one, kpi1, agent1, two, kpi2, agent2 = [f.result() for f in work]
    assert sorted((one, two)) == ["accepted", "duplicate"]
    assert kpi1 == kpi2 == Decimal("4.000000")
    assert agent1 == agent2 and agent1["state"] == "question"
    assert waste_kpis(engine, eq, c, d)["waste_percent"] == Decimal("4.000000")
    with engine.connect() as conn:
        assert count(conn, "agent_sessions") == 1
        assert count(conn, "waste_reports") == 3


def test_interrupted_connector_lease_recovery(db):
    from backend.microsoft.graph import GraphError
    from backend.microsoft.pipeline import start, finish, status

    engine, url = db
    key = "synthetic-interrupted-connector"
    first, checkpoint = start(engine, key)
    assert checkpoint is None
    with pytest.raises(GraphError, match="connector_busy"):
        start(engine, key)
    with engine.begin() as conn:
        conn.execute(text("UPDATE connector_state SET lease_until=:past WHERE id=:key"),
                     {"past": START.replace(tzinfo=None), "key": key})
    engine.dispose()
    reopened = build_engine(url)
    try:
        assert status(reopened, expected_keys=[key])["alert"]
        second, checkpoint = start(reopened, key)
        assert first != second and checkpoint is None
        with pytest.raises(GraphError, match="lease_lost"):
            finish(reopened, key, first, "success", None, "stale-cursor")
        assert finish(reopened, key, second, "success", None, "new-cursor")["status"] == "success"
        with reopened.connect() as conn:
            rows = dict(conn.execute(text("SELECT id,status FROM connector_runs")).all())
            assert rows == {first: "interrupted", second: "success"}
            assert conn.execute(text("SELECT checkpoint FROM connector_state")).scalar_one() == "new-cursor"
        assert not status(reopened, expected_keys=[key])["alert"]
    finally:
        reopened.dispose()
