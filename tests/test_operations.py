"""Offline synthetic fixtures. No network, identity or tenant required."""

import json
import secrets
import os
from datetime import datetime, timedelta
import httpx
import pytest
from sqlalchemy import text
from backend.agents import operations as ops, shift_model
from backend.db import build_engine
from backend.intelligence.common import RuleError
from test_shift_supervisor import api, EQ, ARGS, HEAD, response  # noqa: F401


def configure(m):
    m.setattr(shift_model, "_requests", [])
    for k, v in dict(
        APP_MODE="synthetic",
        AUTH_MODE="demo",
        DEMO_WRITE_ENABLED="1",
        DEMO_PROVIDER="azure",
        AZURE_OPENAI_ENDPOINT="https://example.openai.azure.com",
        AZURE_OPENAI_DEPLOYMENT="tool-test",
        AZURE_OPENAI_AUTH="key",
        AZURE_OPENAI_API_KEY=secrets.token_hex(12),
    ).items():
        m.setenv(k, v)


def test_azure_closed(monkeypatch):
    configure(monkeypatch)
    assert shift_model.provider() == "azure"
    for k, v in [
        ("APP_MODE", "private-dev"),
        ("AUTH_MODE", "verified"),
        ("DEMO_PROVIDER", "other"),
        ("AZURE_OPENAI_ENDPOINT", "https://example.openai.azure.com.evil.invalid"),
        ("AZURE_OPENAI_ENDPOINT", "https://example.openai.azure.com/path"),
        ("AZURE_OPENAI_ENDPOINT", "http://example.openai.azure.com"),
        ("AZURE_OPENAI_API_KEY", ""),
        ("AZURE_OPENAI_API_KEY", "invalid\nvalue"),
        ("AZURE_OPENAI_AUTH", "unknown"),
        ("AZURE_OPENAI_DEPLOYMENT", "bad value"),
    ]:
        with monkeypatch.context() as m:
            m.setenv(k, v)
            assert shift_model.provider() is None


@pytest.mark.parametrize("auth", ["key", "identity"])
def test_model_wire(monkeypatch, auth):
    configure(monkeypatch)
    monkeypatch.setenv("AZURE_OPENAI_AUTH", auth)
    monkeypatch.setattr(shift_model, "identity_token", lambda: "simulated")
    calls = []

    def handle(req):
        assert str(req.url) == "https://example.openai.azure.com/openai/v1/responses"
        if auth == "key":
            assert (
                req.headers["api-key"] == os.environ["AZURE_OPENAI_API_KEY"]
                and "authorization" not in req.headers
            )
        else:
            assert (
                req.headers["authorization"] == "Bearer simulated"
                and "api-key" not in req.headers
            )
        obj = json.loads(req.content)
        assert obj["model"] == "tool-test" and not obj["parallel_tool_calls"]
        assert b"private" not in req.content and b"DEMO" not in req.content
        assert obj["store"] is False and "messages" not in obj
        assert all(t["strict"] and t["type"] == "function" for t in obj["tools"])
        context = json.loads(obj["input"])
        assert set(context) <= {
            "incomplete",
            "coincident",
            "quality_signal",
            "recurring",
            "rising",
            "focus",
        }
        if not calls:
            assert context["focus"] == ["downtime", "quality"]
        calls.append(req.url)
        return httpx.Response(
            200,
            json={
                "status": "completed",
                "output": [
                    {
                        "type": "function_call",
                        "name": "stops",
                        "arguments": "{}",
                        "call_id": "test",
                    }
                ],
            },
        )

    assert (
        shift_model.choose(
            ["quality", "stops"],
            {"private": "DEMO", "hints": ["quality", "downtime", "quality"]},
            httpx.MockTransport(handle),
        )
        == "stops"
    )
    assert len(calls) == 1
    assert shift_model.choose(["quality"], {}, httpx.MockTransport(handle)) is None
    for code in [307, 401, 429, 500]:

        def fail(req):
            return httpx.Response(
                code, headers={"location": "https://invalid.example/"}
            )

        assert shift_model.choose(["quality"], {}, httpx.MockTransport(fail)) is None


def test_no_implicit_model(api, monkeypatch):  # noqa:F811
    configure(monkeypatch)
    calls = []
    monkeypatch.setattr(
        shift_model, "choose", lambda tools, flags: calls.append(tools) or "quality"
    )
    r = api.get("/api/v1/studio/shift", params=ARGS).json()
    assert r["provider"] == "azure" and not calls
    r = api.post(
        "/api/v1/demo/studio/shift", json=ARGS | dict(model=True), headers=HEAD
    ).json()
    assert r["engine"] == "Azure OpenAI" and len(calls) == 1
    assert (
        api.get("/api/v1/studio/activity", params=dict(role="manager")).status_code
        == 200
    )
    assert len(calls) == 1
    for extra in (
        dict(model=True, hints=["other"]),
        dict(model=True, hints=["quality"] * 7),
    ):
        assert (
            api.post(
                "/api/v1/demo/studio/shift", json=ARGS | extra, headers=HEAD
            ).status_code
            == 422
        )
    api.post(
        "/api/v1/demo/studio/shift", json=ARGS | dict(model=True, tick=0), headers=HEAD
    ).raise_for_status()
    assert len(calls) == 1


def test_persistent_monitor(api, monkeypatch):  # noqa:F811
    monkeypatch.setenv("AUTH_MODE", "demo")
    db = build_engine()
    with pytest.raises(RuleError):
        ops.cycle(db)
    monkeypatch.setenv("DEMO_MONITOR_ENABLED", "1")
    now = datetime(2026, 1, 1, 12)
    with db.connect() as c:
        before = c.execute(text("select id,row_version from cases order by id")).all()
    with db.connect() as conn:
        assert ops.follow(
            conn, EQ, {"old": {}}, {"old": {"status": "recurrence"}}, 2
        ) == {"failed": 1}
    first = ops.cycle(db, now)
    assert first["changed"] == 4
    assert ops.cycle(db, now + timedelta(minutes=3))["changed"] == 0
    assert ops.cycle(db, now + timedelta(hours=1))["changed"] == 4

    def read(role):
        result = api.get("/api/v1/studio/activity", params={"role": role})
        assert result.status_code == 200, result.text
        return result.json()

    manager = read("manager")
    assert len(manager["history"]) == 8
    assert all("decision" in h["brief"] for h in manager["history"])
    assert manager["lines"][EQ]["decision"]["reports"]
    assert read("operator")["history"] == []
    assert len(manager["lines"]) == 4
    assert not any(str(cid) in json.dumps(manager) for cid, _ in before)
    with db.connect() as c:
        assert (
            c.execute(text("select id,row_version from cases order by id")).all()
            == before
        )
        assert (
            c.execute(
                text(
                    "select count(*) from audit_events where event_type='advisory_refresh'"
                )
            ).scalar_one()
            == 8
        )
    for name, val in [
        ("DEMO_WRITE_ENABLED", "0"),
        ("APP_MODE", "private-dev"),
        ("AUTH_MODE", "verified"),
    ]:
        with monkeypatch.context() as m:
            m.setenv(name, val)
            with pytest.raises(RuleError):
                ops.cycle(db)
    db.dispose()


def test_correlated_hours_require_exact_evidence():
    from backend.agents.supervisor import replay

    plan = replay(EQ, 0, "rise")
    found = ops.correlate(plan)
    assert found and {r["tag"] for r in found} == {"D-A"}
    lines = {
        e: dict(gaps=[], end=plan["end"], matches=found if i < 2 else [])
        for i, e in enumerate(ops.PROFILES)
    }
    shared = ops.common(lines)
    assert len(shared) == len(found)
    assert shared[0]["lines"] == ["DEMO-01", "DEMO-02"]
    lines["DEMO-02"]["matches"] = [found[0] | dict(at="different")]
    assert ops.common(lines) == []
    lines["DEMO-04"]["end"] = "misaligned"
    assert ops.common(lines) is None
    assert not ops.correlate(plan | dict(gaps=["quality"]))
    for h in plan["hours"]:
        h["observations"] = {}
    assert not ops.correlate(plan)


def test_revision_preview(api):  # noqa:F811
    from backend.agents import studio
    from backend.intelligence.common import reflected

    engine = build_engine()
    with engine.connect() as conn:
        tab = reflected(conn, "configuration_versions")["configuration_versions"]
        base = studio.scope_book(studio.template(), EQ)
        from backend.ingestion.action_book import parse_book

        new = studio.scope_book(
            parse_book(studio.sample(revision=True, guided=True)), EQ
        )
        preview = ops.simulate_revision(conn, EQ, new, base, tab)
        assert preview["reports"] == 16 and preview["changed"] > 0
        assert preview["parameter_changes"] == 4
        unchanged = ops.simulate_revision(conn, EQ, new, new, tab)
        assert not unchanged["changed"] and not unchanged["examples"]
    engine.dispose()


def test_watch_length(monkeypatch):
    for value in ["1", "7", "2.0", "-2", "x"]:
        monkeypatch.setenv("DEMO_WATCH_PERIODS", value)
        with pytest.raises(RuleError):
            ops.window_count()
    monkeypatch.setenv("DEMO_WATCH_PERIODS", "6")
    assert ops.window_count() == 6


def test_azure_failure_is_not_a_write(monkeypatch):
    configure(monkeypatch)

    def provider(request):
        return httpx.Response(200, json=response("approve"))

    assert shift_model.choose(["tags"], {}, httpx.MockTransport(provider)) is None
    monkeypatch.setenv("AZURE_OPENAI_AUTH", "identity")

    def no_token():
        raise RuntimeError("inaccessible")

    monkeypatch.setattr(shift_model, "identity_token", no_token)
    assert shift_model.choose(["tags"], {}, httpx.MockTransport(provider)) is None


def test_paired_evaluation():
    from qa.check_shift_provider import evaluate

    offline = evaluate()
    assert offline["rules_matched"] == offline["pairs"] == 32
    assert offline["trials"] == 0
    fallback = evaluate(lambda *_: None)
    assert fallback["effective_matched"] == fallback["fallback"] == 64
    assert fallback["matched"] == fallback["stable"] == fallback["accepted"] == 0
    biased = evaluate(lambda allowed, flags: allowed[0])
    assert biased["accepted"] == 64 and biased["stable"] < 32 and biased["matched"] < 64
