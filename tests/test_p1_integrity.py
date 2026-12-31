"""P1 independent regression: invented source records and locally signed identities."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO
from pathlib import Path
import json
import warnings
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import waste_workbook
from backend.intelligence.forecast import forecast
from backend.main import create_app
from backend.microsoft.config import settings
from test_microsoft import db, identity, EQ, T, API, CLIENT, MAN, OP, REVIEW, OUT  # noqa: F401

START = datetime(2020, 1, 1, tzinfo=timezone.utc)
END = START + timedelta(hours=16)
PARAMS = {"equipment_id": EQ, "start": START.isoformat(), "end": END.isoformat()}
ROOT = "/api/v1/verified"


def scalar(db, sql):  # noqa: F811
    with db[0].connect() as conn:
        return conn.execute(text(sql)).scalar_one()


def test_exact_json_decimal_integer_and_replay(db):  # noqa: F811
    # Above IEEE-754 exact-integer limit, but within signed BIGINT.
    raw = b'[{"id":"precision","equipment":"DEMO-01","defect":"D-A","timestamp":"2020-01-01T00:00:00Z","quantity":9007199254740993.0}]'
    kwargs = dict(kind="quality", external_key="synthetic-precision", revision="1", payload=raw, fmt="json")
    assert ingest(db[0], **kwargs).status == "accepted"
    assert ingest(db[0], **kwargs).status == "duplicate"
    assert scalar(db, "SELECT quantity FROM quality_observations WHERE external_key='precision'") == 9007199254740993
    assert scalar(db, "SELECT COUNT(*) FROM quality_observations WHERE external_key='precision'") == 1


def test_fraction_near_bigint_not_rounded_to_valid_count(db):  # noqa: F811
    raw = b'[{"id":"fraction","equipment":"DEMO-01","defect":"D-A","timestamp":"2020-01-01T00:00:00Z","quantity":9007199254740992.5}]'
    result = ingest(db[0], kind="quality", external_key="synthetic-fraction", revision="1", payload=raw, fmt="json")
    assert result.status == "rejected"
    assert "invalid_count" in {d.code for d in result.diagnostics}
    assert scalar(db, "SELECT COUNT(*) FROM quality_observations") == 2


def test_duplicate_zip_member_rejected_without_replacement(db):  # noqa: F811
    rows = json.loads(Path("fixtures/synthetic/sources.json").read_text())["waste"]
    source, target = BytesIO(waste_workbook(rows)), BytesIO()
    with ZipFile(source) as incoming, ZipFile(target, "w") as outgoing:
        for entry in incoming.infolist():
            outgoing.writestr(entry.filename, incoming.read(entry))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            outgoing.writestr("xl/worksheets/sheet1.xml", incoming.read("xl/worksheets/sheet1.xml"))
    result = ingest(db[0], kind="waste", external_key="synthetic-waste", revision="2", expected_previous="1", payload=target.getvalue(), fmt="xlsx")
    assert result.status == "rejected"
    assert "duplicate_workbook_member" in {d.code for d in result.diagnostics}
    assert scalar(db, "SELECT COUNT(*) FROM waste_reports") == 2


def test_copilot_kpi_rejected_revision_and_recovery(db, identity):  # noqa: F811
    verifier, token = identity
    rows = json.loads(Path("fixtures/synthetic/sources.json").read_text())["waste"]
    original = rows[0]["production"]
    with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as client:
        h = {"Authorization": token()}
        before = client.get(ROOT + "/kpis", params=PARAMS, headers=h).json()
        assert before["waste_percent"] == "4.666667" and before["source_ids"]
        rows[0]["production"] = -1
        rejected = ingest(db[0], kind="waste", external_key="synthetic-waste", revision="2", expected_previous="1", payload=waste_workbook(rows), fmt="xlsx")
        assert rejected.status == "rejected"
        retained = client.get(ROOT + "/kpis", params=PARAMS, headers=h).json()
        assert retained["source_ids"] == before["source_ids"]
        assert retained["production"] == 1500 and retained["waste"] == 70
        assert retained["waste_percent"] is None and retained["pareto"] is None
        assert "latest_source_rejected" in retained["warnings"]
        assert all(row["computed_rate"] is None for row in retained["reports"])
        rows[0]["production"] = original
        assert ingest(db[0], kind="waste", external_key="synthetic-waste", revision="3", expected_previous="1", payload=waste_workbook(rows), fmt="xlsx").status == "accepted"
        corrected = client.get(ROOT + "/kpis", params=PARAMS, headers=h).json()
        assert corrected["waste_percent"] == "4.666667" and corrected["source_ids"] != before["source_ids"]
        assert "latest_source_rejected" not in corrected["warnings"]


def series(n):
    a = START.replace(tzinfo=None)
    return [dict(starts_at=a+timedelta(days=i), ends_at=a+timedelta(days=i+1), rate=Decimal(2)+Decimal(i)/10, source_id="invented") for i in range(n)]


@pytest.mark.parametrize("invalid", [float("nan"), float("inf"), -1, 101, True, "2.0"])
def test_invalid_forecast_rate_cannot_create_projection(invalid):
    rows = series(65)
    rows[-1]["rate"] = invalid
    out = forecast(rows, 7, 25)
    assert out["projection"] == [] and out["training_days"] == 0


def test_ambiguous_duplicate_forecast_day_fails_closed():
    rows = series(65)
    rows.insert(1, dict(rows[0], rate=90))
    out = forecast(rows, 7, 25)
    assert out["projection"] == [] and out["status"] == "insufficient_history"


def test_forecast_independent_constant_series_and_all_horizons():
    rows = series(152)
    for row in rows:
        row["rate"] = Decimal("5.25")
    out = forecast(rows, 30, 40)
    assert out["status"] == "directional"
    assert len(out["projection"]) == 30
    for i, (prediction, error) in enumerate(zip(out["projection"], out["backtest"]), 1):
        assert prediction["no_action"] == 5.25 and prediction["with_action"] == 3.15
        assert prediction["lower"] == prediction["upper"] == 5.25
        assert error["samples"] == 152-28-i+1
        assert error["linear_mae_pp"] == error["rolling_mae_pp"] == 0


def test_duplicate_authorization_headers_fail_closed(db, identity):  # noqa: F811
    verifier, token = identity
    with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as client:
        both = [("Authorization", token()), ("Authorization", token(OUT, "Waste.Operator"))]
        assert client.get(ROOT+"/kpis", params=PARAMS, headers=both).status_code == 401
        assert client.get(ROOT+"/kpis", params=PARAMS, headers=list(reversed(both))).status_code == 401


def test_ambiguous_canonical_identity_grants_fail_closed(monkeypatch):
    monkeypatch.setenv("AUTH_MODE", "verified")
    for name, value in {"ENTRA_TENANT_ID":T,"ENTRA_API_ID":API,"ENTRA_SPA_ID":CLIENT,"ENTRA_ALLOWED_CLIENT_IDS":json.dumps([CLIENT])}.items():
        monkeypatch.setenv(name, value)
    first = {"role":"operator","equipment_ids":[EQ]}
    second = {"role":"manager","equipment_ids":[EQ]}
    monkeypatch.setenv("ENTRA_EQUIPMENT_GRANTS", json.dumps({MAN:first, MAN.replace("-", ""):second}))
    with pytest.raises(RuntimeError, match="configuration invalid"):
        settings()
    monkeypatch.setenv("ENTRA_EQUIPMENT_GRANTS", '{'+json.dumps(MAN)+':'+json.dumps(first)+','+json.dumps(MAN)+':'+json.dumps(second)+'}')
    with pytest.raises(RuntimeError, match="configuration invalid"):
        settings()


@pytest.mark.parametrize("oid,role,expected", [(MAN,"Waste.Manager",200),(OP,"Waste.Operator",200),(REVIEW,"Waste.Reviewer",200),(OUT,"Waste.Operator",403)])
def test_copilot_read_role_matrix(db, identity, oid, role, expected):  # noqa: F811
    verifier, token = identity
    with TestClient(create_app(db[1], "no-ui", verifier=verifier)) as client:
        h = {"Authorization":token(oid,role)}
        for route in ("/kpis", "/copilot/cases"):
            assert client.get(ROOT+route, params=PARAMS, headers=h).status_code == expected
