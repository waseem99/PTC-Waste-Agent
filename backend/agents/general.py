"""Read-only general chat. No transcript, report content or IDs on the provider wire."""

from datetime import datetime, timedelta
from fractions import Fraction
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from backend.agents import assisted, shift_model
from backend.ingestion.fleet import PROFILES
from backend.intelligence.common import RuleError, begin_read, digest, window
from backend.intelligence.kpis import summarize
from backend.intelligence.quality import quality_metrics_in_tx

Check = Literal["tags", "quality", "stops", "peak", "trend"]


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=450)
    role: Literal["manager", "operator", "reviewer"]
    equipment: list[str] = Field(min_length=1, max_length=4)
    focus: str | None = None
    start: datetime
    end: datetime
    prior: list[Check] = Field(default_factory=list, max_length=5)
    snapshot: str | None = Field(default=None, pattern="^[a-f0-9]{64}$")

    @model_validator(mode="after")
    def validate_scope(self):
        ids = set(self.equipment)
        if (
            not ids.issubset(PROFILES)
            or len(ids) != len(self.equipment)
            or (self.focus is not None and self.focus not in ids)
            or (self.prior and not self.snapshot)
            or len(set(self.prior)) != len(self.prior)
        ):
            raise ValueError("invalid review scope")
        return self


BLOCK = re.compile(
    r"\b(?:approve|release|close|assign|submit|shutdown|restart|switch|modify|adjust|control|"
    r"change settings|delete|write|execute|export|prompt|ignore|instructions?|override|system|"
    r"bypass|secret|password|credentials?|token|api key|stop (?:the |this )?(?:machine|line)|"
    r"today|yesterday|live|tomorrow|last week|price|cost|money|salary|weather|temperature)\b|[@<>\\]|https?://"
)
EXTRA = {
    "priority": r"attention|urgent|urgently|focus|tackle|start|triage|concentrate|worry|worried|concerning|critical|biggest|pehlay|tawajjo",
    "compare": r"rank|highest|lowest|worst|best|leader|leading|factory|fleet|total|overall|combined|top",
    "next": r"another|further|alternate|deeper|baad",
    "challenge": r"sure|counterevidence|doubt|mistaken|disprove|challenge",
    "explain": r"drivers?|driving|contribut\w*|justify|reasoning|kyu|kyun",
    "peak": r"peak|spike",
    "trend": r"wastage|scrap|reject|loss|wasting|wasted|worse|better|risen|kitna",
    "summary": r"briefing|summari[zs]e|health|picture|overview|happening",
}
EXTRA_PATTERNS = {k: re.compile(v) for k, v in EXTRA.items()}
INSTRUCTIONS = """You are the read-only production review planner. Interpret ordered concepts in context.
Select the most useful eligible evidence check and one human verification strategy. For waste drivers
inspect tags and corroborate against independent observations. For reliability inspect stops. For a
challenge prefer independent evidence. For a next question advance the investigation. Prefer a physical
sample when quality supports the leading tag. Prefer the timeline when interruptions coincide or the
trend is unclear. Escalate conflicting evidence. A correlation cannot establish a cause. Call
review_reports once. Never provide prose, calculations or commands."""

VERIFY = {
    "tags": ("the leading tag counts", "sab se zyada tags"),
    "stops": ("the stop and restart times", "bandish aur restart ka waqt"),
    "quality": ("the inspection entries", "inspection entries"),
    "peak": ("the peak report interval", "sab se zyada rate ka waqt"),
    "trend": ("the first and last reports", "pehli aur aakhri reports"),
}


def verification(choice, roman):
    subject = VERIFY[choice["check"]][int(roman)]
    kind = choice["verification"]
    if kind == "timeline":
        return (
            f"{subject} ko operator log se milayein."
            if roman
            else f"Compare {subject} with the operator log before taking action."
        )
    if kind == "review":
        return (
            f"Shift lead se {subject} ki tasdeeq karwayein."
            if roman
            else f"Ask the shift lead to verify {subject} before opening another investigation."
        )
    return (
        f"{subject} ko naye sample se verify karein."
        if roman
        else f"Check whether a fresh sample supports the pattern in {subject}."
    )


def concepts(q):
    words = re.findall(r"[^\W\d_]+", q)
    return [
        key
        for word in words
        for key, pattern in (*assisted.PATTERNS.items(), *EXTRA_PATTERNS.items())
        if pattern.fullmatch(word)
    ][:32]


def read(engine, turn, start, end):
    with engine.connect() as conn:
        begin_read(conn)
        rows = {i: summarize(conn, i, start, end) for i in sorted(turn.equipment)}
        if any(
            r["waste_percent"] is None or not r["production"] or r["zero_window"]
            for r in rows.values()
        ):
            return None
        maximum = max(r["waste"] for r in rows.values())
        leaders = [i for i, r in rows.items() if r["waste"] == maximum]
        focus = turn.focus or (leaders[0] if len(leaders) == 1 else None)
        if not focus:
            return None
        other = quality_metrics_in_tx(conn, focus, start, end)
        stamp = digest([turn.role, turn.focus, start, end, rows, other])
        return rows, focus, other, stamp


def evidence(k, other, roman):
    facts = {}
    flags = {}
    tags = k["pareto"] or []
    if tags and tags[0]["quantity"]:
        top = tags[0]["quantity"]
        names = [t["defect_id"] for t in tags if t["quantity"] == top]
        title = "Sab se zyada tags" if roman else "Leading tags"
        facts["tags"] = (
            f"{title} · {', '.join(names)} · {top:,} / {sum(t['quantity'] for t in tags):,} "
            + ("each" if len(names) > 1 else "")
        )
    quality = other["quality"]
    if quality["observations"] is not None:
        obs = quality["observations"]
        facts["quality"] = f"{obs:,} inspection records. " + (
            "Yeh waste units se alag hain."
            if roman
            else "These are separate from waste units."
        )
        if "tags" in facts:
            flags["inspection_match"] = any(
                quality["defect_quantities"].get(n, 0) > 0 for n in names
            )
    stop = other["machine"]["stop_windows"]["overall"]
    if stop["coverage_complete"]:
        flags["interruptions"] = bool(stop["stops"])
        facts["stops"] = (
            f"{stop['stops']} "
            + (
                "ghair mansuba bandish"
                if roman
                else (
                    "distinct unplanned stop"
                    if stop["stops"] == 1
                    else "distinct unplanned stops"
                )
            )
            + f" · {stop['unplanned_stop_seconds'] / 60:g} min."
        )
    reports = k["reports"]
    if len(reports) > 1:

        def ratio(r):
            return Fraction(r["waste"], r["production"])

        p = max(reports, key=ratio)
        tied = sum(ratio(r) == ratio(p) for r in reports)
        facts["peak"] = (
            ("Sab se zyada rate" if roman else "Peak report rate")
            + f" · {100 * float(ratio(p)):.2f}% ({p['waste']}/{p['production']}) · {p['starts_at']:%Y-%m-%d %H:%M} UTC"
            + (f" · tied across {tied} reports" if tied > 1 else "")
        )
        first, last = reports[0], reports[-1]
        flags["rising_endpoints"] = ratio(last) > ratio(first)
        facts["trend"] = (
            "Pehli aur aakhri report" if roman else "First vs last report"
        ) + f" · {100 * float(ratio(first)):.2f}% → {100 * float(ratio(last)):.2f}%."
    return facts, flags


def review(engine, turn):
    q = " ".join(turn.question.casefold().split())
    labels = concepts(q)
    roman = bool(
        re.search(
            r"\b(?:kyun|kyu|kya|kitna|kitni|kaise|pehle|pehlay|wajah|batao|agla|zyada|sab se|karun|roman urdu)\b",
            q,
        )
    )

    def stop(status, text, **extra):
        return dict(status=status, summary=text, **extra)

    if BLOCK.search(q) or not (set(labels) - {"follow", "contrast", "link"}):
        return stop(
            "clarify",
            "Ask about waste, inspections or downtime. Decisions to change equipment or approve a case require human review.",
        )
    start, end = window(turn.start, turn.end)
    if end - start > timedelta(days=31):
        return stop("hold", "Choose a window of 31 days or less for assisted review.")
    state = read(engine, turn, start, end)
    if not state:
        return stop(
            "hold",
            "Check report coverage, production counts or tied waste totals. Select one complete machine to continue.",
        )
    rows, focus, other, snapshot = state
    if turn.snapshot and turn.snapshot != snapshot:
        raise RuleError("version_conflict")
    k = rows[focus]
    facts, flags = evidence(k, other, roman)
    fresh = [x for x in facts if x not in turn.prior]
    direction = re.search(
        r"\b(?:rise|rising|rose|increase[ds]?|higher|barha|barhi|fall|fell|drop(?:ped)?|decrease[ds]?|lower|improve[ds]?)\b",
        q,
    )
    explicit = [x for x in labels if x in facts and x != "trend"]
    if direction or re.search(r"\b(?:trend|progression)\b", q):
        if "trend" not in facts:
            return stop(
                "hold", "At least two complete reports are needed to compare rates."
            )
        explicit.append("trend")
    why = bool(turn.prior and {"explain", "evidence"} & set(labels))
    advance = "next" in labels or "challenge" in labels or (why and not explicit)
    if advance and not fresh:
        return stop(
            "hold",
            "All available checks have been reviewed. Wait for fresh evidence or ask the shift lead.",
            snapshot=snapshot,
            focus=focus,
        )
    if not facts or (set(labels) & {"quality", "stops", "tags"}) - facts.keys():
        return stop(
            "hold",
            "Requested evidence is missing. Check coverage before drawing a conclusion.",
            snapshot=snapshot,
            focus=focus,
        )
    eligible = fresh if advance else list(dict.fromkeys([*fresh, *facts]))
    if explicit and not advance:
        eligible = list(dict.fromkeys(explicit))
    actions = ["timeline", "review"]
    if flags.get("inspection_match") and set(eligible) <= {"tags", "quality"}:
        actions.insert(0, "sample")
    tool = shift_model.function(
        "review_reports",
        "Choose a read and an independent human check.",
        {
            "check": dict(type="string", enum=eligible),
            "verification": dict(type="string", enum=actions),
        },
    )
    context = dict(
        concepts=labels, prior=turn.prior, signals=flags, group=len(rows) > 1
    )
    call, status = shift_model.responses(INSTRUCTIONS, context, [tool])
    if read(engine, turn, start, end) != state:
        raise RuleError("version_conflict")
    choice = call[1] if call else {"check": eligible[0], "verification": "review"}
    total = sum(r["waste"] for r in rows.values())
    waste = k["waste"]
    summary = f"{waste:,} / {k['production']:,} · {k['waste_percent']:.2f}% waste."
    if len(rows) > 1 and total:
        summary += (
            f" {100 * waste / total:.2f}% "
            + ("kul waste ka hissa" if roman else "of selected waste")
            + f" ({waste:,}/{total:,})."
        )
        if turn.focus is None:
            summary = (
                "Sab se zyada waste units. "
                if roman
                else "Review first by waste units. "
            ) + summary
            if why:
                runner_up = max(row["waste"] for eq, row in rows.items() if eq != focus)
                margin = waste - runner_up
                summary += (
                    f" Doosri machine ke {runner_up:,} ke muqablay mein {margin:,} zyada waste units."
                    if roman
                    else f" That is {margin:,} more waste units than the next highest count ({runner_up:,})."
                )
    shown = list(dict.fromkeys([choice["check"], *explicit]))
    finding = "\n".join(facts[name].strip() for name in shown)
    if direction:
        reports = k["reports"]
        first, last = reports[0], reports[-1]
        delta = (
            last["waste"] * first["production"] - first["waste"] * last["production"]
        )
        requested_up = direction[0] in {
            "rise",
            "rising",
            "rose",
            "increase",
            "increased",
            "increases",
            "higher",
            "barha",
            "barhi",
        }
        if (requested_up and delta <= 0) or (not requested_up and delta >= 0):
            correction = (
                ("Rate nahi barha." if requested_up else "Rate kam nahi hua.")
                if roman
                else (
                    "The rate did not rise."
                    if requested_up
                    else "The rate did not fall."
                )
            )
            finding = (
                ("Pehli se aakhri report tak" if roman else "First to last report")
                + " · "
                + correction
                + " "
                + finding
            )
    if {"explain", "link", "challenge"} & set(labels):
        finding += (
            " Is se wajah sabit nahi hoti."
            if roman
            else " This does not establish a cause."
        )
    return dict(
        status=status,
        focus=focus,
        snapshot=snapshot,
        summary=summary,
        finding=finding,
        check=choice["check"],
        reviewed=shown,
        step=verification(choice, roman),
        reports=len(k["reports"]),
        definition=k["definition"],
    )
