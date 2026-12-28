"""Compare next-check choices against fixed synthetic fixtures. Offline by default."""

import argparse
import os
import json
from itertools import product
from datetime import datetime
from backend.agents import shift_model, studio, supervisor


def evaluate(choose=None):
    eq = "DEMO-01"
    book = studio.scope_book(studio.template(), eq)
    counts = dict(
        pairs=0,
        rules_matched=0,
        trials=0,
        accepted=0,
        matched=0,
        stable=0,
        fallback=0,
        effective_matched=0,
    )
    for gap, repeat, stop, quality, rising in product([False, True], repeat=5):
        # A single elevated hour can coincide with a stop even in a flat shift.
        rows = []
        for i in range(16):
            waste = 5 if i < 8 else 12 if i == 8 else 6 if rising else 4
            rows.append(
                dict(
                    id=str(i),
                    source=str(i),
                    p=100,
                    w=waste,
                    tags={"D-A": waste},
                    stops=int(i == 8 and stop),
                    quality={"D-A": int(i == 8 and quality)},
                )
            )
        plan = supervisor.analyze(
            eq,
            datetime(2020, 1, 2),
            rows,
            int(stop),
            [],
            None if gap else book,
            dict(open=0, recurrence=int(repeat)),
        )
        # Expected first read from the fixture, independent of supervisor output.
        expected = (
            "coverage"
            if gap
            else "history"
            if repeat
            else "stops"
            if stop
            else "quality"
            if quality
            else "tags"
        )
        counts["pairs"] += 1
        counts["rules_matched"] += int(plan["baseline"] == expected)
        if choose is None:
            continue
        allowed = plan["order"][:1] if plan["gaps"] else plan["order"]
        picks = []
        for tools in (allowed, allowed[::-1]):
            result = choose(tools, plan["signals"])
            valid = result in tools
            counts["trials"] += 1
            counts["accepted"] += int(valid)
            counts["matched"] += int(valid and result == expected)
            counts["fallback"] += int(not valid)
            counts["effective_matched"] += int(
                (result if valid else plan["baseline"]) == expected
            )
            picks.append(result)
        counts["stable"] += int(picks[0] in allowed and picks[0] == picks[1])
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=["azure", "local"])
    requested = parser.parse_args().provider
    if requested and (
        shift_model.provider() != requested or os.getenv("APP_MODE") != "synthetic"
    ):
        parser.error("Requested synthetic provider is unavailable.")
    result = evaluate(shift_model.choose if requested else None)
    print(json.dumps({"provider": requested or "none", **result}))
    if (
        result["rules_matched"] != result["pairs"]
        or result["matched"] != result["trials"]
    ):
        raise SystemExit("Review mismatches before enabling any provider.")
