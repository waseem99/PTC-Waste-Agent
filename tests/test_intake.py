import sqlite3
from hashlib import sha256
from datetime import timedelta
from io import BytesIO
import pytest
from openpyxl import load_workbook
from backend.intake.ledger import (
    validate,
    schedule,
    mapping,
    init,
    ingest,
    read,
    MINUTE,
)
from backend.intake.fixtures import jobs, START, END, CLOCK, export
from backend.intake.replay import predict, metric, rehearsal


def test_end_to_end():
    view = rehearsal("complete")
    assert len(view["lines"]) == 4
    for line in view["lines"].values():
        assert line["stops"]["overall"]["stops"] == 1
        assert [h["stops"] for h in line["stops"]["hours"]] == [1, 1, 0]
        assert line["decision"] == "Independent review required"


def edit(raw, cell, value):
    book = load_workbook(BytesIO(raw))
    book.active[cell] = value
    dest = BytesIO()
    book.save(dest)
    return dest.getvalue()


def test_weighted_totals_and_coverage():
    c = rehearsal("complete")
    line = c["lines"]["DEMO-03"]
    q = line["quality"]
    assert q["sample"] == 690 and q["a"] == 24 and q["b"] == 12
    assert q["rate"] == round(3600 / 690, 4) and q["a_rate"] == round(2400 / 690, 4)
    assert line["waste"] == dict(production=620, waste=33, rate=round(3300 / 620, 4))
    stop = line["stops"]["overall"]
    assert (
        stop["running_seconds"] == 9600
        and stop["planned_stop_seconds"] == 300
        and stop["unplanned_stop_seconds"] == 900
    )
    assert float(stop["mtbf_hours"]) == 2.666667
    assert [v["expected"] for v in c["feeds"]] == [3, 12, 3, 1]
    assert c["audit"][-1]["status"] == "duplicate" and not c["alerts"]
    assert metric([dict(a=0, b=0, sample=0)], "quality")["rate"] is None
    assert metric([dict(a=0, b=0, sample=25)], "quality")["rate"] == 0


@pytest.mark.parametrize(
    "scenario,outcome", [("missing", "unavailable"), ("invalid", "rejected")]
)
def test_missing_or_malformed_is_unknown(scenario, outcome):
    view = rehearsal(scenario)
    assert len(view["alerts"]) == 1 and view["feeds"][1]["received"] == 11
    assert [e["status"] for e in view["audit"] if e["job"] == view["alerts"][0]["job"]][
        -1
    ] == outcome
    for line in view["lines"].values():
        assert line["decision"] == "Awaiting evidence" and line["quality"] is None
        assert line["hours"][2]["quality"] is None and line["hours"][1]["quality"]


def test_recovery_and_failed_followup():
    view = rehearsal("recovered")
    assert not view["alerts"] and view["lines"] == rehearsal("complete")["lines"]
    assert [e["status"] for e in view["audit"]].count("retry") == 2
    assert all(
        x["decision"] == "Reinvestigate"
        for x in rehearsal("persistent")["lines"].values()
    )


def test_historical_backtest_and_future_exclusion():
    j = jobs()[0]
    rows = validate(j, export(j), mapping())["DEMO-02"]
    p = predict(rows, END)
    assert p["days"] == 30 and p["holdouts"] == 7 and p["error"] > 0
    assert p["estimate"] == metric(rows[-7:], "waste")["rate"]
    assert not predict(rows[:-1], END)
    assert not predict(rows, END - timedelta(days=1))
    assert not rehearsal("sparse")["lines"]["DEMO-02"]["forecast"]


def test_cadences():
    assert len(schedule(START, START + 59 * MINUTE, CLOCK)) == 3
    assert len(schedule(START, START + 60 * MINUTE, CLOCK)) == 6
    with pytest.raises(ValueError):
        schedule(START, END, {**CLOCK, "states": None})


@pytest.mark.parametrize(
    "cell,value",
    [
        ("A2", "other"),
        ("E2", -1),
        ("D2", "=1+1"),
        ("D2", False),
        ("C2", "2020-03-01T11:00:00"),
        ("B2", START.isoformat()),
        ("D2", 0),
    ],
)
def test_reject_bad_workbooks(cell, value):
    j = jobs()[1]
    if cell == "B2":
        value = (START + MINUTE).isoformat()
    with pytest.raises(ValueError):
        validate(j, edit(export(j), cell, value), mapping())


def test_mapped_column():
    j = jobs()[1]
    data = edit(export(j), "D1", "Inspected")
    m = mapping()
    with pytest.raises(ValueError):
        validate(j, data, m)
    m["quality"]["columns"]["sample"] = "Inspected"
    assert len(validate(j, data, m)) == 4


def test_restart_retry_and_changed_revision(tmp_path):
    path = tmp_path / "training.db"
    db = sqlite3.connect(path)
    init(db)
    j = jobs()[1]
    raw = export(j)

    def accept(job):
        return raw, sha256(raw).hexdigest()

    def late(job):
        raise TimeoutError

    delays = []

    def run(fetch):
        return ingest(db, j, fetch, mapping(), delays.append)

    assert run(late) == "unavailable" and delays == [1, 2]
    assert not read(db, j)
    assert run(accept) == "accepted"
    db.close()
    db = sqlite3.connect(path)
    export.cache_clear()
    raw = export(j)
    assert run(accept) == "duplicate" and read(db, j)
    raw = edit(raw, "D2", 200)
    assert run(accept) == "conflict" and not read(db, j)
    assert db.execute("SELECT COUNT(*) FROM intake").fetchone()[0] == 1
    db.close()
