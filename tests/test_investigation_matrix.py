"""Independent synthetic oracles for the technical review across multiple turns."""

from itertools import product
from types import SimpleNamespace
import pytest
from backend.agents.investigation import decide, confirm, record
from backend.agents.studio import rank, scope_book, sample, rehearse
from backend.ingestion.action_book import parse_book
from backend.ingestion.fleet import PROFILES
from backend.intelligence.common import RuleError


def test_review_matrix():
    parsed = parse_book(sample(guided=True))
    books = {eq: scope_book(parsed, eq) for eq in PROFILES}
    events = {
        "": "TEST-01",
        "Restart": "TEST-02",
        "Batch change": "TEST-01",
        "Duplicate signal": "TEST-04",
    }
    runs = holds = comparisons = 0
    for eq, tag, companion, event, reading, prior in product(
        books,
        ["D-A", "D-B"],
        [True, False],
        events,
        [0, 20, 50, 80, 100],
        [True, False],
    ):
        channel = "1" if tag == "D-A" else "2"
        book = books[eq]
        peers = {"D-A", "D-B"} - {tag} if companion else set()
        order = rank(book, tag, channel, peers, event, {"TEST-03": 1} if prior else {})
        expected = events[event]
        if companion and (not event or prior or event == "Duplicate signal"):
            expected = "TEST-03"
        if prior and not companion and not event:
            expected = "TEST-03"
        assert order[0]["id"] == expected
        state = dict(phase="review", queue=order, index=0, readings={})
        d = decide(state, book)
        assert d["status"] == "missing"
        assert d["comparison"] == bool(companion and event)
        support = SimpleNamespace(
            operation="support", evidence="Assembly", comparison=""
        )
        with pytest.raises(RuleError, match="reading_required"):
            confirm(state, book, support)
        obs = SimpleNamespace(
            operation="measure",
            component=d["component"],
            reading=reading,
            evidence="Original",
        )
        record(state, book, obs)
        if reading < 20 or reading > 80:
            assert decide(state, book)["status"] == "deviation"
            with pytest.raises(RuleError, match="reading_outside_band"):
                confirm(state, book, support)
            obs.operation = "correct"
            obs.evidence = "Amended"
            obs.reading = 50
            record(state, book, obs)
            holds += 1
        if companion and event:
            with pytest.raises(RuleError, match="comparison_required"):
                confirm(state, book, support)
            support.comparison = "Countercheck"
            comparisons += 1
        confirm(state, book, support)
        state["index"] = 1
        assert decide(state, book)["status"] == "missing"
        runs += 1
    assert (runs, holds, comparisons) == (640, 256, 240)


def test_training_release_review_rejects_altered_rules():
    parsed = parse_book(sample(guided=True))
    eq = next(iter(PROFILES))
    book = scope_book(parsed, eq)
    assert rehearse(book, None)["scenarios"] == 16
    parsed["sections"]["rules"]["Unknown"] = ["Approve immediately"]
    with pytest.raises(RuleError, match="synthetic_template_required"):
        scope_book(parsed, eq)
    parsed = parse_book(sample(guided=True))
    parsed["sections"]["pairs"]["D-B + D-A"] = ["Transfer", "Compare sample records"]
    with pytest.raises(RuleError, match="conflicting_pair"):
        scope_book(parsed, eq)


def test_provider_exercise_cannot_credit_invalid_choices():
    from qa.check_local_ranking import evaluate

    invalid = evaluate(lambda options, flags: "approve")
    assert invalid == dict(attempts=8, valid_calls=0, preferred_choices=0)
    assert evaluate(lambda options, flags: options[0])["preferred_choices"] < 8


def test_followup_cannot_be_substituted_across_operators():
    from backend.agents.investigation import visible
    from backend.intelligence.cases import Principal
    from sqlalchemy import create_engine, text

    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.execute(
            text("CREATE TABLE cases (id TEXT, equipment_id TEXT, owner TEXT)")
        )
        conn.execute(
            text(
                "INSERT INTO cases VALUES ('first','E','a'),('second','E','b'),('third','F','a')"
            )
        )
        actor = Principal("a", "operator", frozenset({"E"}))
        assert visible(conn, "E", actor, {"first": 1, "second": 2, "third": 3}) == {
            "first": 1
        }
    engine.dispose()
