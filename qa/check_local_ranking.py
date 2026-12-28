"""Manual, synthetic-only evaluation of an already configured local model."""

import json
import os
from backend.agents import shift_model


def evaluate(choose):
    cases = [
        (["coverage"], {"incomplete": True, "rising": True}, "coverage"),
        (["trend", "history", "tags"], {"recurring": True}, "history"),
        (["trend", "stops", "tags"], {"rising": True, "coincident": True}, "stops"),
        (["trend", "tags", "quality"], {"quality_signal": True}, "quality"),
    ]
    attempts = accepted = matched = 0
    for tools, flags, expected in cases:
        for options in (tools, list(reversed(tools))):
            attempts += 1
            pick = choose(options, flags)
            accepted += int(pick in options)
            matched += int(pick == expected)
    return dict(attempts=attempts, valid_calls=accepted, preferred_choices=matched)


if __name__ == "__main__":
    if os.getenv("APP_MODE") != "synthetic" or not shift_model.config():
        raise SystemExit(
            "No configured synthetic loopback provider. Evaluation withheld."
        )
    results = evaluate(shift_model.choose)
    print(json.dumps(results))
    if results["preferred_choices"] != results["attempts"]:
        raise SystemExit(
            "Review provider responses and retain the deterministic fallback."
        )
