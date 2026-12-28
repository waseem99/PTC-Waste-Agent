"""Provisional specialist advice. No write capability or external inference."""

from backend.agents import conversation, decisions, investigation, lab, review
from backend.intelligence.common import digest


def observe(rows):
    """Check for a new contradiction even when older observations dominate."""
    last = rows[-1]
    waste = decisions.leaders(last["tags"] or {})
    quality = decisions.leaders(last["quality"] or {})
    matches = sorted(set(waste) & set(quality))
    return dict(
        latest_waste=waste,
        latest_quality=quality,
        matches=matches,
        challenge=bool(waste and quality and not matches),
        stops=last.get("stops"),
        report=last["id"],
    )


def experience(conn, eq, edition, runs, pulse, cutoff=None):
    from backend.agents.command import credits
    from backend.intelligence.advanced import action_outcomes_in_tx

    relevant = {k: r for k, r in runs.items() if r["scope"]["edition"] == edition}
    if not relevant:
        return {}
    history = action_outcomes_in_tx(conn, eq)
    repeated = {r["recurrence_of"] for r in history["recurrences"]}
    outcomes = [r for r in history["outcomes"] if r["case_id"] not in repeated]
    result = {}
    for group in lab.learning(runs, pulse, edition):
        if not group["current"]:
            continue
        scope = {k: group[k] for k in ("edition", "tag", "channel", "sku")}
        same = {k: r for k, r in relevant.items() if r["scope"] == scope}
        weights = credits(conn, same, pulse, scope, outcomes)
        key = (scope["tag"], scope["channel"], scope["sku"])
        result[key] = (
            weights,
            {a["action"] for a in group["actions"] if a["flag"]},
            conversation.earlier(conn, same, pulse, scope, outcomes, weights, cutoff),
            {a["action"]: a["repeated"] for a in group["actions"] if a["repeated"]},
        )
    return result


def routes(d, book, experience):
    """History can break a tie within a selected mapping, never cross scopes."""
    groups = {}
    for c in d["candidates"]:
        groups.setdefault((c["tag"], c["channel"]), []).append(c)
    result = []
    for (tag, channel), items in groups.items():
        for sku in ("Sample A", "Sample B"):
            record = experience.get((tag, channel, sku), ({}, set()))
            prior, flagged = record[:2]
            earlier, repeated = record[2:] if len(record) > 2 else ({}, {})
            queue = sorted(
                items,
                key=lambda c: (
                    c["action"] in flagged,
                    -len(c["reasons"]),
                    -prior.get(c["action"], 0),
                ),
            )
            steps = []
            for c in queue:
                zone = c["component"]
                steps.append(
                    dict(
                        **c,
                        band=investigation.limits(book["parameters"][zone][0]),
                        prior=prior.get(c["action"], 0)
                        if c["action"] not in flagged
                        else 0,
                        referred=c["action"] in flagged,
                        earlier=earlier.get(c["action"])
                        if c["action"] not in flagged
                        else None,
                        repeated=repeated.get(c["action"], 0),
                        review=book["actions"][c["action"]]["action"],
                    )
                )
            result.append(
                dict(
                    tag=tag,
                    channel=channel,
                    sku=sku,
                    steps=steps,
                    compare=book["rules"]["Multiple"][0] == investigation.COMPARE
                    and len({c["component"] for c in items if c["reasons"]}) > 1,
                )
            )
    return result


def prepare(eq, role, line, work, book, history):
    key = digest([eq, role, line, work])
    stage = work["stage"]
    followups = [
        task["followup"] for task in work.get("tasks", []) if task.get("followup")
    ]
    if line["state"] == "unknown":
        return dict(
            key=key,
            followups=followups,
            mode="hold",
            confidence="insufficient",
            routes=[],
            question=work["step"],
            messages=[dict(agent="Waste", text="Request complete hourly coverage.")],
        )
    d = line["decision"]
    o = d["outlook"]
    recent = line["recent"]
    future = next((o[b] for b in ("warning", "critical") if o[b]["hours"]), None)
    risk = f"{line['rate']:.2f}% shift waste. Latest hour {d['latest_hour']:.2f}%."
    if future:
        risk += (
            f" At recent pace the {future['limit']:g}% band could be reached at "
            f"{future['at'][11:16]} UTC. Check the sample before then."
        )
        if o["caution"]:
            risk += " Limited predictive evidence."
    elif line["state"] == "critical":
        risk += " The critical band is already reached."

    def leaders(names):
        return ", ".join(names) or "unconfirmed"

    quality = (
        f"Latest waste leader · {leaders(recent['latest_waste'])}. "
        f"Inspection leader · {leaders(recent['latest_quality'])}."
    )
    if recent["stops"] is None:
        quality += " Stop history unavailable."
    else:
        quality += f" Stops in that hour · {recent['stops']}."
    question = work["step"]
    missing = d["hold"]
    candidates = d["candidates"]
    supported = bool(
        candidates
        and candidates[0]["lead"]
        and candidates[0]["tag"] in recent["matches"]
    )
    confidence = "corroborated" if supported else "limited"
    options = []
    if stage in {"escalate", "hold", "verify", "watch", "resume"}:
        mode = stage
        confidence = "case review"
    elif missing or recent["challenge"] or not book:
        mode = "hold"
        question = (
            d["step"]
            if missing
            else "Reconcile the latest sample and timestamp with Quality."
        )
    elif stage == "monitor":
        mode = "monitor"
    else:
        mode = "prevent" if future and line["state"] != "critical" else "inspect"
        question = "Which defect did you observe on the sample?"
        options = routes(d, book, history)
    if missing or recent["challenge"]:
        confidence = (
            "contested"
            if recent["challenge"] or missing == "disagreement"
            else "insufficient"
        )
        quality += " Hold station advice. " + (
            d["step"]
            if missing
            else "Recheck the latest sample against the waste report."
        )
    elif supported:
        quality += " Same-hour support is not proof of cause."
    elif options:
        quality += " Earlier matches only. Verify a fresh sample."
    technical = question
    if options:
        c = candidates[0]
        technical = (
            f"{c['tag']} matched in {len(c['reports'])} hours. "
            "Confirm the defect, channel and sample type before ranking stations."
        )
    messages = [dict(agent="Waste", text=risk), dict(agent="Quality", text=quality)]
    if recent["challenge"] or missing == "disagreement":
        messages.append(
            dict(
                agent="Waste",
                text="Shift totals cannot resolve this conflict. Compare the same hour before proceeding.",
            )
        )
    messages.append(dict(agent="Technical", text=technical))
    assessment = review.build(line, work, options, mode, question)
    if assessment["status"] == "watch" and mode == "monitor":
        question = assessment["question"]
        messages[-1]["text"] = question
    if assessment["options"]:
        messages[-1]["text"] = assessment["conclusion"] + " " + technical
    return dict(
        review=assessment,
        followups=followups,
        key=digest([key, options, assessment]),
        mode=mode,
        confidence=confidence,
        messages=messages,
        question=question,
        routes=options,
        referrals={
            k: book["rules"][k][0] for k in ("Damage", "Material", "Contamination")
        }
        if book
        else {},
    )


def queue(lines, work, aligned):
    """Peel tied groups without turning a missing report into a lower rank."""
    from backend.agents.command import priority

    groups = []
    remaining = dict(lines)
    if not aligned:
        return groups
    while remaining:
        ids, reason = priority(remaining, {k: work[k] for k in remaining}, True)
        if not ids:
            break
        groups.append(dict(ids=ids, reason=reason))
        for eq in ids:
            del remaining[eq]
    return groups
