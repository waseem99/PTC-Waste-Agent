from decimal import Decimal
from backend.intelligence.diagnosis import compare_tags


def test_rate_is_not_share_and_a_missing_target_is_unknown():
    rows, lead = compare_tags(
        {"a": 45, "b": 41, "c": 64},
        1688,
        {"a": (Decimal(2), "v1"), "b": (Decimal("2.4"), "v2")},
    )
    assert [x["status"] for x in rows] == ["above", "above", "unknown"]
    assert rows[0]["share"] == 30 and round(rows[0]["rate"], 2) == Decimal("2.67")
    assert rows[0]["quantity"] == 45 and lead is None


def test_exact_order_and_ties():
    rows, lead = compare_tags(
        {"a": 20001, "b": 20000},
        1000000,
        {"a": (Decimal(2), "one"), "b": (Decimal(2), "two")},
    )
    assert [x["status"] for x in rows] == ["above", "within"] and lead == "a"
    rows, lead = compare_tags(
        {"a": 4, "b": 4}, 100, {"a": (Decimal(2), "one"), "b": (Decimal(2), "two")}
    )
    assert lead is None and len(rows) == 2


def test_shift_snapshot_and_published_limits(tmp_path, monkeypatch):
    from alembic import command
    from alembic.config import Config
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from datetime import datetime, timezone
    from backend.main import create_app
    from backend.seed import seed
    from backend.intelligence.cases import Principal
    from backend.intelligence.targets import publish_target

    machine = "DEMO-03"
    url = f"sqlite:///{tmp_path / 'operator.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("APP_MODE", "synthetic")
    command.upgrade(Config("alembic.ini"), "head")
    seed(url, profile="fleet")
    path = "/api/v1/studio/diagnosis"
    query = dict(
        equipment_id=machine, start="2020-01-01T10:00Z", end="2020-01-01T16:00Z"
    )
    with TestClient(create_app(url, "no-ui")) as client:
        result = client.get(path, params=query)
        assert result.headers["cache-control"] == "no-store"
        snap = result.json()
        assert snap["practice"] and snap["leader"] == "D-A"
        assert [r["status"] for r in snap["rows"]] == ["above", "above"]
        assert snap["production"] == 750 and snap["waste"] == 40
        assert len(snap["reports"]) == 6
        assert (
            client.get(path, params={**query, "equipment_id": "none"}).status_code
            == 422
        )
        assert client.get(path, params={**query, "end": "2020-01-01T17:00Z"}).json()[
            "hold"
        ]
        db = create_engine(url)
        actor = Principal("demo-manager", "manager", frozenset({machine}))
        publish_target(
            db,
            actor,
            machine,
            "defect_tag_percent",
            4,
            datetime(2020, 1, 1, tzinfo=timezone.utc),
            defect_id="D-A",
        )
        changed = client.get(path, params=query).json()
        assert not changed["practice"] and changed["leader"] is None
        assert changed["rows"][1]["status"] == "unknown"
        assert changed["revision"] != snap["revision"]
        db.dispose()
