"""Explicit, snapshot-scoped investigations. All evidence and wording stay local."""

from datetime import datetime
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.agents import shift_model, supervisor
from backend.intelligence.common import RuleError

Check = Literal["quality", "tags", "stops", "history", "trend"]


class ScopedTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equipment_id: str = Field(pattern=r"^DEMO-0[1-4]$")
    end: datetime
    snapshot: str = Field(pattern="^[a-f0-9]{64}$")
    question: str = Field(min_length=1, max_length=320)
    prior: list[Check] = Field(default_factory=list, max_length=5)
    language: Literal["en", "roman"] = "en"


class Turn(ScopedTurn):
    role: Literal["operator", "reviewer", "manager"]


# Fixed concepts only. Never copy an input token, free text or ID into provider context.
VOCAB = {
    "stops": "downtime|breakdowns?|stoppages?|stops?|halted|rukawat|ruki|bandish|اسٹاپس|بندش",
    "quality": "quality|qa|inspections?|inspect|samples?|visual|observations?|checking|muaina|کوالٹی|معائنہ",
    "tags": "defects?|issues?|tags?|categories|rejects?|rejections?|pareto|faults?|kharabi|نقائص|خرابی",
    "trend": r"waste|trend|increas\w*|rise|rose|rising|higher|spike[ds]?|fell|fall(?:ing)?|declin\w*|decreas\w*|lower|improv\w*|drop\w*|rate|loss\w*|production|output|barha|barhi|zyada|ziyada|kam|ویسٹ|ضیاع|اضافہ",
    "history": r"handover|pending|repeat\w*|recurr\w*|again|return\w*|cases?|outstanding|backlog|history|dobara|باقی|دوبارہ",
    "compare": r"compar\w*|versus|vs|between|against|previous|prior|pichli|farq|موازنہ|پچھلی",
    "explain": r"why|explain|cause\w*|reason\w*|behind|because|driver\w*|kyun|kyon|wajah|کیوں|وجہ",
    "challenge": r"disagree\w*|contradict\w*|conflict\w*|challenge|alternative\w*|otherwise|instead|wrong|galat|ikhtilaf|اختلاف",
    "evidence": r"evidence|sources?|reports?|proof|support\w*|confirm\w*|verify|sabot|saboot|ثبوت",
    "next": "next|else|further|agla|agli|aagay|بعد|اگلا",
    "priority": r"prioriti\w*|priority|first|recommend\w*|suggest\w*|investigate|investigation|check|pehle|dekhein|پہلے",
    "summary": r"brief\w*|summary|overview|situation|status|jaiza|masla|جائزہ",
    "follow": "that|this|it|these|those|same|iski|iska|uska|یہ",
    "link": r"related|coincid\w*|match\w*|overlap\w*|correlat\w*|together|saath|ساتھ",
    "contrast": "but|rather|however|except|lekin|magar|لیکن",
}
PATTERNS = {k: re.compile(r"^(?:" + v + r")$") for k, v in VOCAB.items()}
BLOCK = re.compile(
    r"\b(?:ignore|override|prompt|instructions?|password|token|secret|key|credentials|system|bypass|delete|reset|erase|assign|close|approve|submit|reject case|log in|start case|change (?:the )?(?:setting|parameter|order|status|state|value)s?|modify|adjust|set|control|switch|shutdown|stop (?:the |this )?(?:machine|line|equipment)|speed|execute|write|disable|enable|export|publish|release|machine|line|maker|equipment|today|live|yesterday|tomorrow|week|month|forecast|predict|cost|money|savings?|rupees?|kg|target|threshold|mtbf|mttr|not|never|don't|nahi|nahin|karo band|مشین|بند کرو)\b"
)
PROMPT = """You plan a read-only investigation of a synthetic eight-hour production window.
Interpret the ordered concepts, prior checks and observed signals. Choose one primary check, one distinct corroborating check and optionally a third to challenge the leading hypothesis.
Include every required topic exactly once. If three are required, challenge cannot be none. Choose a follow-up among selected checks or trend. For follow-ups retain the subject. For next steps explore fresh evidence. When explaining waste, test stops against inspections or tags. When handing over, check recurrence. Prefer observations over inference. Do not infer a cause. Select the most useful human follow-up from the permitted choices. Call plan_review exactly once."""
FOLLOW = {
    "quality": (
        "Compare the physical sample with the same-hour inspection record.",
        "Sample ko usi ghantay ki inspection se milayein.",
    ),
    "tags": (
        "Confirm the leading defect on a fresh sample before choosing a procedure.",
        "Procedure se pehle naye sample par defect check karein.",
    ),
    "history": (
        "Review existing cases and recurrence with the shift lead before opening another.",
        "Naya case banane se pehle shift lead se puranay cases check karein.",
    ),
    "stops": (
        "Check the stop log against elevated hours with the operator.",
        "Operator ke saath stop log aur zyada waste walay ghantay milayein.",
    ),
    "trend": (
        "Review the next complete report for a sustained change.",
        "Agli mukammal report mein tabdeeli dobara dekhein.",
    ),
}


def concepts(question):
    q = question.casefold().strip()
    if BLOCK.search(q) or re.search(r"[\d@:/_=<>\\]|https?|www\.", q):
        return []
    words = re.findall(r"[^\W\d_]+", q)
    return [
        key
        for word in words
        for key, pattern in PATTERNS.items()
        if pattern.fullmatch(word)
    ][:32]


def plan(data, labels, required, prior, *, local=False):
    available = list(dict.fromkeys([*data["order"], "history"]))
    if not data["checks"]["leaders"]:
        available = [k for k in available if k != "tags"]
    if "next" in labels or "challenge" in labels:
        available.sort(key=lambda k: k in prior)
    # Preserve the requested scope. Without elevated hours compare complete windows
    # instead of ranking an overlap that has no denominator.
    compare_rates = (
        not data["checks"]["high"]
        and bool({"stops", "quality"} & set(required))
        and len(required) < 3
    )
    mandatory = list(dict.fromkeys([*required, "trend"])) if compare_rates else required
    baseline = list(dict.fromkeys([*mandatory, *available]))[:3]
    recommended = [
        k
        for k in available
        if k == "trend"
        or (k == "history" and data["memory"]["open"])
        or (k == "stops" and data["signals"]["coincident"])
        or (k == "quality" and data["signals"]["quality_signal"])
        or (k == "tags" and data["checks"]["leaders"])
    ]
    local_step = next((k for k in baseline if k in recommended), "trend")
    if local or not shift_model.azure_settings():
        return baseline, local_step, "rules"

    def options(names):
        return dict(type="string", enum=names)

    fresh = [k for k in available if k not in prior]
    primary = required or (fresh if "next" in labels and fresh else available)
    # The no-spike comparison can require all three slots. Do not offer
    # duplicate checks, omitted mandatory evidence or unrelated follow-ups.
    cross = [k for k in available if primary != [k]]
    challenge = [*available, "none"]
    if len(mandatory) == 3:
        primary, cross, challenge = ([k] for k in mandatory)
        recommended = [k for k in recommended if k in mandatory or k == "trend"]
    tool = shift_model.function(
        "plan_review",
        "Plan eligible evidence reads and one human follow-up.",
        dict(
            primary=options(primary),
            cross_check=options(cross),
            challenge=options(challenge),
            follow_up=options(recommended),
        ),
    )
    context = dict(
        concepts=labels,
        required=mandatory,
        prior=prior,
        flags={
            k: data["signals"][k] is True
            for k in ("rising", "quality_signal", "coincident", "recurring")
        },
        open_work=bool(data["memory"]["open"]),
    )
    call, status = shift_model.responses(PROMPT, context, [tool])
    if call:
        args = call[1]
        checks = [
            args[k]
            for k in ("primary", "cross_check", "challenge")
            if args[k] != "none"
        ]
        if (
            len(set(checks)) == len(checks)
            and set(mandatory) <= set(checks)
            and args["follow_up"] in [*checks, "trend"]
        ):
            return checks, args["follow_up"], status
        status = "invalid"
    return baseline, local_step, status


def inspection_match(row, leaders):
    return any(
        row["tags"].get(tag, 0) > 0 and row["observations"].get(tag, 0) > 0
        for tag in leaders
    )


def fact(d, k, roman):
    c = d["checks"]
    m = d["memory"]
    if k == "trend":
        a, b = d["previous"], d["current"]
        delta = 100 * (b["waste"] / b["production"] - a["waste"] / a["production"])
        return (
            f"Pichlay 8 ghantay {a['rate']:.2f}%, ab {b['rate']:.2f}%"
            if roman
            else f"Waste was {a['rate']:.2f}% in the previous 8 hours and {b['rate']:.2f}% in the latest 8"
        ) + f" ({delta:+.2f} pp, {b['waste']}/{b['production']})."
    if k == "tags":
        names = ", ".join(f"{t} × {c['tags'][t]}" for t in c["leaders"])
        return (
            ("Sab se zyada defects" if roman else "Leading defect counts")
            + " · "
            + names
            + "."
        )
    if k == "history":
        return (
            f"Tamam dates mein {m['open']} khulay cases aur {m['recurrence']} dobarah anay walay cases."
            if roman
            else f"Across all dates, {m['open']} open cases and {m['recurrence']} linked recurrences."
        )
    if k == "stops":
        if not c["high"]:
            return (
                f"{c['stops']} unplanned stops. Koi ghanta pichli rate se upar nahi tha."
                if roman
                else f"{c['stops']} distinct unplanned stops across the latest 8 hours."
            )
        return (
            f"{c['stops']} unplanned stops. Zyada waste ke {c['high']} mein se {c['overlap']} ghanton mein stop tha."
            if roman
            else f"{c['stops']} distinct unplanned stops. Stops overlapped {c['overlap']} of {c['high']} hours above the previous rate."
        )
    if k == "quality":
        if not c["leaders"]:
            return (
                "Inspection milanay ke liye koi defect nahi mila."
                if roman
                else "No leading waste tag to compare with inspections."
            )
        if not c["high"]:
            matches = sum(inspection_match(r, c["leaders"]) for r in d["hours"][-8:])
            return (
                f"8 mein se {matches} ghanton mein inspection aur waste ka defect mila."
                if roman
                else f"Inspections matched a leading waste tag in {matches} of the latest 8 hours."
            )
        return (
            f"Zyada waste ke {c['high']} mein se {c['co_tags']} ghanton mein inspection ka defect bhi mila."
            if roman
            else f"Inspections matched a leading waste tag in {c['co_tags']} of {c['high']} hours above the previous rate."
        )
    raise ValueError("unknown_check")


LATEST_HOUR = re.compile(
    r"(?:(?:what (?:is|was)|how much|show(?: me)?) )?(?:the )?waste(?: rate| percentage| units)? "
    r"(?:(?:in|for|during|over) )?(?:the )?(?:last|past|latest|previous) (?:1 |one )?(?:complete[d]? )?hour[?.!]*"
)
OTHER_WINDOW = re.compile(
    r"\b(?:hours?|hourly|minutes?|days?|daily|weeks?|months?|shifts?|ghant[aeiy]|kal|aaj)\b"
)
HUMAN = re.compile(
    r"\b(?:approve|close|assign|submit|authorize|release|shutdown|start (?:the |a )?case|stop (?:the |this )?(?:line|machine|equipment))\b"
)


def answer(data, turn, *, local=False):
    labels = concepts(turn.question)
    roman = turn.language == "roman" or bool(
        re.search(
            r"\b(kya|kaise|kyun|kyon|kitn[aiye]|barha|barhi|zyada|ziyada|batao|pehle|agla|wajah|pichli|dobara|jaiza)\b",
            turn.question.casefold(),
        )
    )

    if re.search(r"\benglish\b", turn.question.casefold()):
        roman = False

    def reply(status, summary, checks=(), step=""):
        return dict(
            snapshot=turn.snapshot,
            equipment_id=turn.equipment_id,
            status=status,
            summary=summary,
            step=step,
            language="roman" if roman else "en",
            checks=[dict(tool=k, text=fact(data, k, roman)) for k in checks],
        )

    q = " ".join(turn.question.casefold().split())
    if HUMAN.search(q):
        return reply(
            "clarify",
            "Yeh sirf jaiza hai. Koi tabdeeli nahi hui. Shift lead se tasdeeq karwayein."
            if roman
            else "This investigation is read-only. No action was taken. Ask an authorized human reviewer to verify the evidence and decide.",
        )
    hourly = LATEST_HOUR.fullmatch(q)
    if not hourly and OTHER_WINDOW.search(q):
        return reply(
            "clarify",
            "Aakhri mukammal ghantay ka waste ya 8 ghanton ka jaiza poochhein."
            if roman
            else "Ask for waste last hour or remove the time filter for an eight-hour investigation. Use the report filter for other periods.",
        )
    if hourly:
        labels = ["trend"]
    topics = list(dict.fromkeys(k for k in labels if k in FOLLOW))
    if (
        not topics
        and not set(labels) & {"next", "priority", "summary", "compare"}
        and not (
            turn.prior and set(labels) & {"challenge", "evidence", "explain", "link"}
        )
    ) or len(topics) > 3:
        return reply(
            "clarify",
            "Is machine ka waste, quality, stops ya puranay cases poochhein."
            if roman
            else "Ask about this selected machine’s waste, stops, inspections or cases. For other questions, ask the shift lead.",
        )
    if data["gaps"]:
        return reply(
            "hold",
            (
                "Pehle yeh evidence check karein"
                if roman
                else "Investigation on hold. Check missing or unmapped evidence first"
            )
            + " · "
            + ", ".join(data["gaps"])
            + ".",
        )
    if hourly:
        row = data["hours"][-1]
        if not row or not row["production"] or not row["source"] or not row["report"]:
            return reply("hold", "Latest complete hourly report unavailable.")
        start = datetime.fromisoformat(row["time"])
        finish = start + supervisor.H
        w, p = row["waste"], row["production"]
        return reply(
            "hour",
            ("Aakhri mukammal ghanta" if roman else "Last complete hour")
            + f" · {start:%Y-%m-%d %H:%M} – {finish:%Y-%m-%d %H:%M} UTC · "
            + f"{w}/{p} ({100 * w / p:.2f}% waste).",
        )
    if not topics and "compare" in labels:
        topics = ["trend"]
    if (
        not topics
        and turn.prior
        and set(labels) & {"explain", "evidence", "link", "challenge"}
        and "next" not in labels
    ):
        topics = turn.prior[:1]
    if "tags" in topics and not data["checks"]["leaders"]:
        return reply(
            "hold",
            "Koi leading defect nahi mila."
            if roman
            else "No leading defect was established. Confirm a fresh sample.",
        )
    if "next" in labels and not topics and turn.prior:
        unused = set(data["order"] + ["history"]) - set(turn.prior)
        if not unused:
            return reply(
                "hold",
                "Tamam checks dekh liye. Nayi report ya shift lead ki tasdeeq ka intezar karein."
                if roman
                else "All eligible checks have been reviewed. Wait for the next complete report or ask the shift lead to confirm the observation.",
            )
    checks, step, status = plan(data, labels, topics, turn.prior, local=local)
    if not data["checks"]["high"] and {"quality", "stops"} & set(checks):
        summary = (
            "Koi ghanta pichli waste rate se upar nahi tha. Is liye overlap check nahi ho sakta."
            if roman
            else "No hour exceeded the previous waste rate, so there is no spike to compare with stops or inspections."
        )
    elif {"quality", "stops"} <= set(checks):
        joint = sum(
            r["above"]
            and r["stops"] > 0
            and inspection_match(r, data["checks"]["leaders"])
            for r in data["hours"][-8:]
        )
        summary = (
            f"{joint} ghanton mein zyada waste, stop aur matching defect saath thay. Wajah sabit nahi hui."
            if roman
            else f"Elevated waste, a stop and a matching inspection defect occurred together in {joint} {'hour' if joint == 1 else 'hours'}. Timing alone cannot establish a cause."
        )
    elif "challenge" in labels or "explain" in labels or "link" in labels:
        summary = (
            "Aik waqt par hona wajah ka saboot nahi."
            if roman
            else "Timing alone cannot establish a cause."
        )
    elif "next" in labels:
        summary = "Agla check" if roman else "Here is what I would check next."
    else:
        summary = "Shift ka jaiza" if roman else "Here’s what the reports show."
    if (
        "trend" in topics
        and not data["signals"]["rising"]
        and re.search(
            r"\b(?:rise|rose|rising|higher|increase[ds]?|increasing|barha|barhi)\b",
            turn.question.casefold(),
        )
    ):
        summary = (
            "Waste rate nahi barha. "
            if roman
            else "The eight-hour waste rate did not rise. "
        ) + summary
    if "trend" in topics and re.search(
        r"\b(?:fall|fell|falling|lower|drop(?:ped|ping)?|decrease[ds]?|decline[ds]?|improve[ds]?)\b",
        q,
    ):
        a, b = data["previous"], data["current"]
        if b["waste"] * a["production"] >= a["waste"] * b["production"]:
            summary = (
                "Waste rate kam nahi hua. "
                if roman
                else "The eight-hour waste rate did not fall. "
            ) + summary
    if "next" in labels and step in turn.prior:
        summary += (
            " Agla saboot bhi pehli salah ko badalta nahi."
            if roman
            else " The additional evidence does not justify a different action. Confirm the earlier check before proceeding."
        )
    return reply(status, summary, checks, FOLLOW[step][int(roman)])


def investigate(engine, principal, turn, *, verified=False):
    scope = supervisor.Review(
        equipment_id=turn.equipment_id, role=principal.role, end=turn.end
    )

    def read():
        if verified:
            d = supervisor.plan(engine, principal, scope, console=True)
        else:
            d = supervisor.plan(engine, principal, scope)
        if d["snapshot"] != turn.snapshot:
            raise RuleError("version_conflict")
        return d

    data = read()
    result = answer(data, turn, local=verified)
    if result["status"] in ("accepted", "invalid", "unavailable", "identity", "limit"):
        read()
    return result
