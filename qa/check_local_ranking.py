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


def evaluate_signals(choose):
    """All flag combinations and order reversals with a fixed policy oracle."""
    from itertools import product

    keys = ("incomplete", "recurring", "coincident", "quality_signal", "rising")
    cases = valid = matched = consistent = 0
    for values in product((False, True), repeat=len(keys)):
        flags = dict(zip(keys, values))
        expected = next(
            (
                name
                for name, yes in zip(
                    ("coverage", "history", "stops", "quality"), values
                )
                if yes
            ),
            "trend",
        )
        options = (
            ["coverage"]
            if flags["incomplete"]
            else ["trend", "tags", "stops", "quality", "history"]
        )
        picks = []
        for order in (options, list(reversed(options))):
            result = choose(order, flags)
            cases += 1
            valid += int(result in order)
            matched += int(result == expected)
            picks.append(result)
        consistent += int(picks[0] in options and picks[0] == picks[1])
    return dict(
        attempts=cases,
        valid_calls=valid,
        preferred_choices=matched,
        stable_pairs=consistent,
    )


if __name__ == "__main__":
    if os.getenv("APP_MODE") != "synthetic" or not shift_model.config():
        raise SystemExit(
            "No configured synthetic loopback provider. Evaluation withheld."
        )
    results = evaluate_signals(shift_model.choose)
    print(json.dumps(results))
    if results["preferred_choices"] != results["attempts"]:
        raise SystemExit(
            "Review provider responses and retain the deterministic fallback."
        )
