"""Read-only follow-up messages. The saved workflow owns every case transition."""

from datetime import datetime, timezone


def measured(case, pulse, stage, step):
    if pulse["case_status"] not in (
        "action_recorded",
        "awaiting_verification",
        "closed",
        "escalated",
    ):
        return None
    points = pulse["points"]
    quality = pulse.get("quality_check", {})
    status = "pending"
    if (
        stage == "escalate"
        or pulse["recurring"]
        or quality.get("status") == "increased"
    ):
        status = "review"
    elif len(points) == 3 and quality.get("status") == "lower":
        if (
            stage == "verified"
            and pulse["status"] == "verified"
            and pulse["case_status"] == "closed"
        ):
            status = "verified"
        elif stage == "verify":
            status = "observed"
    return dict(
        label=f"{pulse['tag']} · case {case[-7:]}",
        status=status,
        windows=max(0, len(points) - 1),
        step=step,
        kind="case",
        reports=[p["report"] for p in points],
        quality=quality.get("counts", []),
        rates=[
            round(100 * p["waste"] / p["production"], 4)
            for p in points
            if p.get("production")
        ],
    )


def simulated(eq, history, choices, codes):
    """Recompute after delayed recovery or rewind. Never credit a mixed response."""
    result = []
    for i, code in enumerate(choices):
        if code not in codes:
            continue
        tag = codes[code]
        rows = [frame[eq] for frame in history[i : i + 3]]
        base = rows[0]
        rates = [round(100 * r["w"] / r["p"], 4) for r in rows]
        quality = [(r["quality"] or {}).get(tag) for r in rows]
        # A response affects the next two hours. Windows overlap at adjacent decisions.
        if any(other in codes and abs(i - j) == 1 for j, other in enumerate(choices)):
            status, step = (
                "review",
                "Responses overlap. Review the observations separately.",
            )
        elif None in quality:
            status, step = "pending", "Wait for the delayed inspection report."
        elif (
            any(
                r["w"] * base["p"] > base["w"] * r["p"]
                or r["tags"][tag] * base["p"] > base["tags"][tag] * r["p"]
                for r in rows[1:]
            )
            or max(quality[1:]) > quality[0]
        ):
            status, step = (
                "review",
                "At least one indicator increased. Recheck the sample with Quality.",
            )
        elif (
            all(
                r["w"] * base["p"] < base["w"] * r["p"]
                and r["tags"][tag] * base["p"] < base["tags"][tag] * r["p"]
                for r in rows[1:]
            )
            and max(quality[1:]) < quality[0]
        ):
            status = "observed"
            step = (
                "Both signals improved. Wait for one more hour."
                if len(rows) < 3
                else "Both signals improved for two hours. Simulated evidence only."
            )
        else:
            status, step = (
                "review",
                "Improvement is inconclusive. Compare both reports before continuing.",
            )
        if len(history) == 8 and len(rows) < 3:
            status, step = (
                "pending",
                "Shift ended before the second follow-up. Hand over for review.",
            )
        result.append(
            dict(
                label=f"{tag} · response at hour {i + 1}",
                kind="simulation",
                windows=len(rows) - 1,
                status=status,
                step=step,
                quality=quality,
                rates=rates,
                reports=[row["id"] for row in rows],
            )
        )
    return result[::-1]


def earlier(conn, runs, pulse, scope, outcomes, weights, cutoff):
    """Cite only comparable verified observations completed before this shift."""
    from backend.agents import studio

    if not weights or not cutoff:
        return {}
    boundary = datetime.fromisoformat(cutoff).replace(tzinfo=None)
    references = {}
    reductions = {}
    by_case = {r["case_id"]: r for r in outcomes}
    for cid, run in runs.items():
        p = pulse.get(cid)
        if (
            not p
            or p["status"] != "verified"
            or p["recurring"]
            or p.get("quality_check", {}).get("status") != "lower"
            or len(p["points"]) != 3
            or p["action"] not in weights
            or cid not in by_case
        ):
            continue
        if p["action"] not in studio.past(
            [by_case[cid]], {cid: run}, scope
        ) or not studio.current_pair(conn, run):
            continue
        last = (
            datetime.fromisoformat(p["points"][-1]["starts_at"])
            .astimezone(timezone.utc)
            .replace(tzinfo=None)
        )
        duration = datetime.fromisoformat(run["ends_at"]) - datetime.fromisoformat(
            run["starts_at"]
        )
        if last + duration > boundary:
            continue
        points = p["points"]
        if all(point.get("production") and point.get("waste") is not None for point in points) and points[0]["waste"]:
            base = points[0]["waste"] / points[0]["production"]
            if any(point["waste"] / point["production"] >= base for point in points[1:]):
                continue
            after = sum(v["waste"] for v in points[1:]) / sum(v["production"] for v in points[1:])
            reductions.setdefault(p["action"], []).append(100 * (1 - after / base))
        ref = references.setdefault(p["action"], dict(count=0, latest=""))
        ref["count"] += 1
        ref["latest"] = max(ref["latest"], last.isoformat() + "Z")
    for action, values in reductions.items():
        if len(values) == references[action]["count"]:
            references[action]["reduction"] = round(sum(values) / len(values), 2)
    return references
