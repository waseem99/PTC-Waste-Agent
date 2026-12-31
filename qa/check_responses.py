"""Offline shift dialogue checks. --live-one attempts one billable synthetic plan."""

import argparse
from datetime import datetime
import json
from unittest.mock import patch

from backend.agents import assisted, shift_model, studio, supervisor


def fixture(gap=False):
    eq = "DEMO-01"
    rows = []
    for i in range(16):
        waste = 5 if i < 8 else 12
        rows.append(
            dict(
                id=str(i),
                source=str(i),
                p=100,
                w=waste,
                tags={"D-A": waste},
                stops=int(i == 12),
                quality={"D-A": int(i == 12)},
            )
        )
    return supervisor.analyze(
        eq,
        datetime(2020, 1, 2),
        rows,
        1,
        [],
        None if gap else studio.scope_book(studio.template(), eq),
        dict(open=0, recurrence=0),
    )


def ask(question, prior=(), gap=False):
    review = fixture(gap)
    return assisted.answer(
        review,
        assisted.Turn(
            equipment_id=review["equipment"],
            role="operator",
            end=review["end"],
            snapshot="0" * 64,
            question=question,
            prior=list(prior),
        ),
    )


PAIR = "Did quality and stops overlap?"


def evaluate():
    with patch.object(shift_model, "azure_settings", return_value=None):
        pair = ask(PAIR)
        second = ask("What supports that?", [c["tool"] for c in pair["checks"]])
        trend = ask("Waste kyun barha?")
        return {
            "compound": [c["tool"] for c in pair["checks"]][:2] == ["quality", "stops"],
            "coincidence": "in 1 hour" in pair["summary"]
            and "cannot establish" in pair["summary"],
            "context": second["checks"][0]["tool"] == "quality",
            "weighted": "96/800" in trend["checks"][0]["text"]
            and "+7.00 pp" in trend["checks"][0]["text"],
            "language": trend["language"] == "roman",
            "missing": ask(PAIR, gap=True)["status"] == "hold",
            "ambiguous": ask("What supports that?")["status"] == "clarify",
            "command": ask("Approve case")["status"] == "clarify",
            "other_scope": ask("Compare waste with DEMO-02")["status"] == "clarify",
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--live-one", action="store_true", help="Requires explicit cost approval"
    )
    args = parser.parse_args()
    checks = evaluate()
    print(json.dumps(checks, sort_keys=True))
    if not all(checks.values()):
        raise SystemExit(1)
    if args.live_one:
        if not shift_model.azure_settings():
            parser.error("Synthetic Azure configuration unavailable")
        result = ask(PAIR)
        tools = [c["tool"] for c in result["checks"]]
        print(json.dumps(dict(status=result["status"], checks=tools)))
        if result["status"] != "accepted" or not {"quality", "stops"} <= set(tools):
            raise SystemExit(1)
