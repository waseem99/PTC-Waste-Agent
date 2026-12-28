"""Isolated training frames and scoped learning. No mutation or model calls."""

from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal

from backend.agents import decisions, studio, team
from backend.ingestion.fleet import PROFILES
from backend.intelligence.common import RuleError

STORIES = ("spike", "defect", "recovery", "failure", "gap", "recurrence")
RESPONSES = ("scripted", "observe", "effective", "ineffective")
POLICY = (2, 8, Decimal("4"), Decimal("5"))
H = timedelta(hours=1)


def play(eq, story, response):
    if eq not in PROFILES or story not in STORIES or response not in RESPONSES:
        raise RuleError("invalid_practice")
    _, book = studio.active([], eq)
    production = PROFILES[eq][0]
    frames, rows = [], []
    outcome = response
    if response == "scripted":
        outcome = {
            "recovery": "effective",
            "failure": "ineffective",
            "recurrence": "effective",
            "gap": "effective",
        }.get(story, "observe")
    for i in range(1, 9):
        end = datetime(2020, 1, 1, 10) + i * H
        returned = story == "recurrence" and i >= 7 and response == "scripted"
        high = i >= 3 and (i <= 4 or outcome != "effective" or returned)
        waste = round(production * (0.1 if high else 0.02))
        # In the disagreement exercise the first classified samples differ.
        different = story == "defect" and i in (3, 4)
        late = story == "gap" and i == 5
        row = dict(
            id=f"practice-{i}",
            p=production,
            w=waste,
            tags={"D-A": waste},
            quality={"D-B" if different else "D-A": waste * 2},
            stops=0,
        )
        rows.append(row)
        available = rows[:-1] if late else rows
        cutoff = end - H if late else end
        review = decisions.assess(available, cutoff, POLICY, book)
        data = team.project(available, 8 - len(available))
        state = "monitor"
        step = "Keep watching the next hourly report."
        if late:
            state = "missing"
            step = (
                "The 14:00–15:00 report is delayed. Hold comparisons until it arrives."
            )
        elif returned:
            state = "recurrence"
            step = "The defect returned after two better reports. Escalate the repeat for independent review."
        elif review["hold"]:
            state = "challenge"
            step = review["step"]
        elif i >= 5 and outcome != "observe":
            if i == 5:
                state = "waiting"
                step = (
                    "The first follow-up is available. Wait for the next complete hour."
                )
            elif all(
                r["w"] < rows[3]["w"]
                and r["quality"]["D-A"] < rows[3]["quality"]["D-A"]
                for r in rows[-2:]
            ):
                state = "review"
                step = "Two comparable reports improved. Request independent verification. The case remains open."
            else:
                state = "escalate"
                step = "No sustained improvement. Escalate for review before another intervention."
        elif high:
            state = "investigate"
            step = review["step"]
        if story == "gap" and i == 6:
            step = "Delayed report reconciled. " + step
        current = team.quality_agent(available)
        quality = (
            "Inspections pending."
            if late
            else "Inspection leaders · "
            + (", ".join(review["quality_leaders"]) or "unknown")
        )
        if review["hold"] == "disagreement":
            quality += ". Waste leads on D-A. Classify another sample."
        frames.append(
            dict(
                hour=i,
                at=end.hour,
                state=state,
                rate=None if late else data["rate"],
                production=None if late else production,
                waste=None if late else waste,
                forecast=None if late else data["forecast"],
                counts=None if late else current["counts"],
                action=outcome != "observe" and i >= 5,
                exchange=[
                    "Missing hourly report."
                    if late
                    else f"{waste} waste units in {production} produced this hour.",
                    quality,
                    step,
                ],
            )
        )
    return frames


def learning(runs, pulse, edition):
    """Caller has already applied line and actor visibility to both inputs."""
    groups = defaultdict(dict)
    for cid, p in pulse.items():
        run = runs[cid]
        scope = run["scope"]
        book = run.get("pinned")
        action = p["action"]
        if not book or action not in book["actions"] or p["version"] != run["version"]:
            continue
        if (
            p["status"]
            not in {
                "verified",
                "reassess",
                "recurrence",
                "wait",
                "review",
                "decision",
                "submit",
            }
            or p["case_status"] == "investigating"
        ):
            continue
        q = p.get("quality_check", {}).get("status")
        if p["status"] == "recurrence" or p["recurring"]:
            outcome = "repeated"
        elif p["status"] == "reassess" or q == "increased":
            outcome = "failed"
        elif (
            p["status"] == "verified"
            and p["case_status"] == "closed"
            and run["phase"] == "attested"
            and q == "lower"
        ):
            outcome = "verified"
        else:
            outcome = "pending"
        group = groups[tuple(scope[k] for k in ("edition", "tag", "channel", "sku"))]
        target = book["actions"][action]
        entry = group.setdefault(
            action,
            dict(
                action=action,
                component=target["component"],
                hypothesis=target["hypothesis"],
                verified=0,
                failed=0,
                repeated=0,
                pending=0,
                examples=[],
            ),
        )
        entry[outcome] += 1
        entry["examples"].append(dict(id=cid, at=p["starts_at"], outcome=outcome))
    result = []
    for (version, tag, channel, sku), by_action in sorted(groups.items(), reverse=True):
        for entry in by_action.values():
            entry["examples"] = sorted(
                entry["examples"], key=lambda e: (e["at"], e["id"]), reverse=True
            )[:5]
            entry["flag"] = bool(entry["repeated"] or entry["failed"] >= 2)
        ordered = sorted(
            by_action.values(),
            key=lambda a: (a["flag"], -a["verified"], a["failed"], a["action"]),
        )
        eligible = [
            a for a in ordered if a["verified"] and not a["flag"] and version == edition
        ]
        leaders = [
            a["action"]
            for a in eligible
            if (a["verified"], a["failed"])
            == (eligible[0]["verified"], eligible[0]["failed"])
        ]
        result.append(
            dict(
                edition=version,
                tag=tag,
                channel=channel,
                sku=sku,
                actions=ordered,
                leaders=leaders,
                current=version == edition,
                review=any(a["flag"] for a in ordered),
            )
        )
    return result
