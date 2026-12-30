"""Constrained second opinions on a specific, revalidated synthetic investigation."""

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.agents import general, shift_model, team
from backend.intelligence.common import RuleError

Topic = Literal["quality", "stops", "follow", "fault", "forecast", "brief"]


class Turn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equipment: str = Field(pattern=r"^DEMO-0[1-4]$")
    role: Literal["manager", "operator", "reviewer"]
    snapshot: str = Field(pattern=r"^[a-f0-9]{64}$")
    case: str | None = Field(None, min_length=1, max_length=64)
    topic: Topic | Literal["explore"]
    question: str = Field(min_length=1, max_length=320)
    prior: list[Topic] = Field(default_factory=list, max_length=6)


def scope(engine, turn):
    result = team.read(engine, turn.role)
    command = result["command"]
    plan = command["inquiries"].get(turn.equipment)
    if not plan or plan["key"] != turn.snapshot:
        raise RuleError("version_conflict")
    tasks = command["lines"][turn.equipment]["tasks"]
    case = next((t for t in tasks if t["id"] == turn.case), None)
    if turn.case and not case:
        raise RuleError("unknown_case")
    return result["lines"][turn.equipment], case


INSTRUCTIONS = """Plan one read-only operator response from the given concepts and observed flags.
Preserve the operator's subject. For an ambiguous follow-up, consider prior checks, then
advance to the most discriminating supported check. Prefer independent corroboration.
If evidence conflicts or an intervention failed, involve a supervisor. A sample check
requires matched inspection data. Never infer root cause from correlation. Use
choose_handoff once. No prose, calculations, machine commands or case mutations."""


def coordinate(engine, turn):
    q = turn.question.lower()
    if general.BLOCK.search(q) or re.search(
        r"\b(?:confirm|publish|disable|enable|operate|set|save|start case)\b", q
    ):
        return {"status": "clarify"}
    line, case = scope(engine, turn)
    if line["state"] == "unknown":
        return {"status": "hold"}
    matched = bool(
        line["quality"]["matches"] and line["paths"] and not line["decision"]["hold"]
    )
    flags = dict(
        matched=matched,
        attention=line["state"] != "normal",
        hold=bool(line["decision"]["hold"]),
        stage=case["stage"] if case else "none",
        late=bool(case and case["late"]),
    )
    options = ["quality", "stops", "brief"]
    if matched:
        options.append("fault")
    if case:
        options.insert(0, "follow")
    if turn.topic == "explore":
        fresh = [t for t in options if t not in turn.prior]
        subjects = fresh or options
    else:
        subjects = [turn.topic]
    peers = [t for t in options if t not in subjects and t != "brief"]
    strategies = ["review"]
    if not flags["late"] and flags["stage"] != "escalate" and not flags["hold"]:
        if matched:
            strategies.insert(0, "sample")
        strategies.append("timeline")
    tool = shift_model.function(
        "choose_handoff",
        "Choose a subject, corroborating observation and human follow-up.",
        {
            "topic": dict(type="string", enum=subjects),
            "peer": dict(type="string", enum=peers or ["brief"]),
            "strategy": dict(type="string", enum=strategies),
        },
    )
    call, status = shift_model.responses(
        INSTRUCTIONS,
        dict(concepts=general.concepts(q), prior=turn.prior, signals=flags),
        [tool],
    )
    scope(engine, turn)
    return dict(
        status=status,
        snapshot=turn.snapshot,
        case=turn.case,
        **(call[1] if call else {}),
    )
