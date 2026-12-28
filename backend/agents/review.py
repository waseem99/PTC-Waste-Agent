"""Read-only triage, competing explanations and bounded response scenarios."""

from fractions import Fraction

from backend.agents.decisions import number


def compare(rows, remaining):
    """Use only arrived, incremental counts. Never combine competing defect tags."""
    result = {}
    latest = rows[-1]
    for tag, count in (latest["tags"] or {}).items():
        if count <= 0 or count > latest["w"] or not remaining:
            continue
        recent = rows[-3:]
        if any(
            r["tags"] is None
            or tag not in r["tags"]
            or not 0 <= r["tags"][tag] <= r["w"]
            for r in recent
        ):
            continue
        per_hour = Fraction(sum(r["tags"][tag] for r in recent), len(recent))
        # One window of at most two hours at a hypothetical 20% improvement.
        horizon = min(2, remaining)
        result[tag] = dict(
            tag=tag,
            hours=horizon,
            now=number(per_hour * horizon / 5),
            wait=number(per_hour * (horizon - 1) / 5),
            samples=len(recent),
        )
    return result


def build(line, work, routes, mode, question):
    d = line["decision"]
    recent = line["recent"]
    estimate = d.get("estimate") or {}
    signal = estimate.get("signal")
    triggers = d["triggers"]
    conflict = recent["challenge"] or d["hold"] == "disagreement"
    if line["state"] == "critical":
        reason = "Critical waste measured"
    elif d["hold"] or conflict:
        reason = "Evidence needs reconciliation"
    elif signal == "review":
        reason = "Shift-end risk warrants review"
    elif "critical_expected" in triggers:
        reason = "Recent pace reaches critical"
    elif line["state"] == "warning":
        reason = "Warning band reached"
    elif "rise" in triggers:
        reason = "Hourly waste is rising"
    elif "warning_expected" in triggers:
        reason = "Recent pace reaches warning"
    elif signal == "watch":
        reason = "Uncertain shift-end risk"
    else:
        reason = "Monitoring hourly reports"
    pending = any(not task["closed"] for task in work.get("tasks", []))
    active = bool(
        triggers or d["hold"] or conflict or pending or signal in {"watch", "review"}
    )
    gaps = []
    hypotheses = []
    options = []
    status = mode
    if pending or mode in {"escalate", "verify", "watch", "resume", "open"}:
        status = "existing"
        gaps.append("Review the linked work before considering another intervention.")
        question = next(
            (t["step"] for t in work["tasks"] if not t["closed"]), work["step"]
        )
    elif mode == "hold" or d["hold"] or conflict:
        status = "hold"
        gaps.append(question)
    elif mode == "monitor":
        if active:
            status = "watch"
            question = (
                "Check the next sample and hourly report before choosing a response."
            )
            gaps.append("A forecast alone cannot establish a defect.")
    elif routes:
        for tag in dict.fromkeys(route["tag"] for route in routes):
            matched = tag in recent["matches"]
            lead = tag in d["quality_leaders"] and tag in d["waste_leaders"]
            matches = next(
                route["steps"][0]["reports"] for route in routes if route["tag"] == tag
            )
            hypotheses.append(
                dict(
                    tag=tag,
                    latest=matched,
                    lead=lead,
                    matched=len(matches),
                    reports=matches,
                    basis="Shift and latest hour agree"
                    if matched and lead
                    else "Latest hour only"
                    if matched
                    else "Earlier leader"
                    if lead
                    else "Secondary signal",
                )
            )
            trial = d.get("comparison", {}).get(tag)
            if trial and matched and lead:
                options.append(dict(**trial, cost=4 if d.get("simulation") else None))
        hypotheses.sort(
            key=lambda h: (h["latest"], h["lead"], h["matched"]), reverse=True
        )
        use_pairs = all(t.get("paired") for t in options)

        def benefit(t):
            return t["paired"]["saved"] if use_pairs else t["now"]

        options.sort(key=benefit, reverse=True)
        gaps.append("Confirm the physical defect, channel and sample type.")
        if not any(h["latest"] and h["lead"] for h in hypotheses):
            gaps.append(
                "The latest pair differs from the shift leaders. Recheck the sample first."
            )
        if len(recent["matches"]) > 1:
            gaps.append("Multiple tags share the lead. Verify which one is present.")
        if not line.get("remaining", 1):
            gaps.append("Shift complete. No response window remains.")
    if status == "hold":
        conclusion = "Hold station advice until the evidence reconciles."
    elif status == "existing":
        conclusion = "Continue the current case. Avoid duplicate work."
    elif options:
        tags = " or ".join(
            t["tag"] for t in options if benefit(t) == benefit(options[0])
        )
        if use_pairs and benefit(options[0]) == 0:
            conclusion = f"Check {tags} before intervening. Similar trials showed no next-hour waste reduction."
        elif use_pairs:
            conclusion = f"Verify {tags} first based on the next-hour savings in comparable simulations."
        else:
            conclusion = f"Verify {tags} first based on the illustrative reduction. Actual savings are unknown."
    else:
        conclusion = question
    if conflict:
        challenge = (
            "Quality challenges the waste ranking. Check sample IDs and timestamps."
        )
    elif d["hold"]:
        challenge = "Quality cannot corroborate a cause from the available evidence."
    elif len(recent["matches"]) > 1:
        challenge = "Quality reports a tie. Technical needs a physical sample to distinguish the candidates."
    elif hypotheses and not hypotheses[0]["lead"]:
        challenge = "Quality sees a change of leader. Technical needs a fresh sample."
    else:
        challenge = (
            "Quality agreement supports investigation. It cannot establish a cause."
        )
    return dict(
        active=active,
        reason=reason,
        status=status,
        gaps=gaps,
        challenge=challenge,
        conclusion=conclusion,
        question=question,
        hypotheses=hypotheses,
        options=options,
        report=recent["report"],
    )
