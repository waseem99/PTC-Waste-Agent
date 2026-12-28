"""Deterministic oracles, all invented. No model installation or private reports."""

import json

import httpx
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from backend.agents import shift_model, supervisor
from backend.agents.supervisor import replay
from backend.intelligence.cases import Principal
from backend.intelligence.common import RuleError
from backend.main import create_app
from backend.seed import seed

EQ = "DEMO-03"
URL = "/api/v1/studio/shift"
ARGS = dict(equipment_id=EQ, role="manager", end="2020-01-01T16:00:00Z")
HEAD = {"Origin": "http://127.0.0.1:8000", "X-Demo-Command": "synthetic-only"}


@pytest.fixture
def api(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'supervisor.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("APP_MODE", "synthetic")
    monkeypatch.setenv("DEMO_WRITE_ENABLED", "1")
    command.upgrade(Config("alembic.ini"), "head")
    seed(url, profile="fleet")
    with TestClient(create_app(url)) as c:
        yield c


def test_shift_ledger(api):
    def get(**kw):
        r = api.get(URL, params=ARGS | kw)
        assert r.status_code == 200, r.text
        return r.json()

    d = get()
    assert d["current"] == dict(production=1000, waste=54, rate=5.4)
    assert d["previous"] == dict(production=1000, waste=56, rate=5.6)
    assert d["checks"]["quality"] == 8
    assert d["checks"]["leaders"] == ["D-A"]
    assert d["memory"]["open"] == 14 and d["memory"]["recurrence"] > 0
    assert d["order"][0] == "history"
    assert d["library"]["checks"] == 16
    assert get(role="operator")["memory"]["pending"][0]["case_id"] is None
    early = get(end="2020-01-01T08:00:00Z")
    assert early["previous"] is None and early["order"][0] == "coverage"
    first = get(equipment_id="DEMO-01")
    assert first["checks"]["stops"] == 1
    assert sum(r["stops"] for r in first["hours"][8:]) == 2
    assert get(tick=4)["simulated"]
    assert api.get(URL, params=ARGS | {"model": True}).status_code == 403
    assert api.get(URL, params=ARGS | {"tick": -1}).status_code == 422
    assert (
        api.get(URL, params=ARGS | {"end": "2020-01-01T11:30:00Z"}).status_code == 422
    )
    assert api.get(URL, params=ARGS | {"equipment_id": "missing"}).status_code == 404
    assert api.post("/api/v1/demo/studio/shift", json=ARGS).status_code == 403
    with pytest.raises(RuleError):
        supervisor.plan(
            None,
            Principal("demo-operator", "operator", frozenset()),
            supervisor.Review(**ARGS),
        )


def response(tool="stops", arguments="{}", content=None):
    return {
        "choices": [
            {
                "finish_reason": "tool_calls",
                "message": {
                    "role": "assistant",
                    "content": content,
                    "tool_calls": [
                        {
                            "type": "function",
                            "function": {"name": tool, "arguments": arguments},
                        }
                    ],
                },
            }
        ]
    }


@pytest.mark.parametrize(
    "raw,expected",
    [
        (response(), "stops"),
        (response("close"), None),
        (response("trend"), None),
        (response(arguments='{"value": 25}'), None),
        (response(content="99%"), None),
        ({}, None),
        ("duplicate", None),
        ("large", None),
        ("timeout", None),
    ],
)
def test_inference_boundaries(raw, expected, monkeypatch):
    monkeypatch.setenv("DEMO_SHIFT_MODEL", "test")
    monkeypatch.setenv("DEMO_SHIFT_MODEL_PORT", "11434")

    def handle(request):
        assert str(request.url) == "http://127.0.0.1:11434/v1/chat/completions"
        data = json.loads(request.content)
        assert [t["function"]["name"] for t in data["tools"]] == ["stops"]
        assert "private" not in data["messages"][1]["content"]
        if raw == "timeout":
            raise httpx.ReadTimeout("test")
        if raw == "duplicate":
            return httpx.Response(200, content='{"choices":[],"choices":[]}')
        if raw == "large":
            return httpx.Response(200, content=" " * 18000)
        return httpx.Response(200, json=raw)

    assert (
        shift_model.choose(
            ["stops"], {"message": "private"}, httpx.MockTransport(handle)
        )
        == expected
    )


def test_model_no_setup_and_coverage_gate(monkeypatch):
    monkeypatch.delenv("DEMO_SHIFT_MODEL", raising=False)
    assert replay(EQ, 1, "rise", model=True)["engine"] == "rules fallback"

    def choose(options, flags):
        assert options == ["coverage"]
        return "coverage"

    monkeypatch.setattr(shift_model, "choose", choose)
    assert replay(EQ, 4, "gap", model=True)["order"][0] == "coverage"


def test_duplicate_and_missing_links():
    from copy import deepcopy

    from backend.agents import studio

    lib = deepcopy(studio.scope_book(studio.template(), EQ))
    assert supervisor.knowledge(lib)["duplicates"] == []
    lib["actions"]["TEST-07"] = lib["actions"]["TEST-01"]
    lib["pairs"]["D-A + D-Z"] = ["Output", "Sample"]
    assert supervisor.knowledge(lib)["duplicates"] == [["TEST-01", "TEST-07"]]
    assert "D-Z" in supervisor.knowledge(lib)["unmapped"]


def test_separate_storylines():
    rising = replay("DEMO-03", 4, "rise")
    assert rising["current"]["rate"] > rising["previous"]["rate"]
    assert rising["checks"]["overlap"] > 0
    assert replay("DEMO-03", 4, "gap")["current"] is None
    assert (
        replay("DEMO-03", 16, "recover")["current"]["rate"] < rising["current"]["rate"]
    )


def test_explicit_model_only_and_override_protection(api, monkeypatch):
    calls = []
    monkeypatch.setenv("DEMO_SHIFT_MODEL", "test")
    monkeypatch.setenv("DEMO_SHIFT_MODEL_PORT", "11434")

    def choose(options, signals):
        calls.append(options)
        return "quality"

    monkeypatch.setattr(shift_model, "choose", choose)
    assert api.get(URL, params=ARGS).json()["model_available"]
    assert not calls
    url = "/api/v1/demo/studio/shift"
    chosen = api.post(url, json=ARGS | {"model": True}, headers=HEAD).json()
    assert chosen["order"][0] == "quality" and chosen["engine"] == "local model"
    partial = api.post(
        url, json=ARGS | {"model": True, "tick": 1, "story": "gap"}, headers=HEAD
    ).json()
    assert calls[-1] == ["coverage"]
    assert partial["order"][0] == "coverage" and partial["engine"] == "rules fallback"
    assert (
        api.post(url, json=ARGS | {"prompt": "extra"}, headers=HEAD).status_code == 422
    )
