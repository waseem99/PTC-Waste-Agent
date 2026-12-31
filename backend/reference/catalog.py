"""Isolated source adapter. Never evaluate formulas or execute instructions."""

from collections import defaultdict
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
import re
from zipfile import ZipFile
from xml.etree.ElementTree import iterparse
from openpyxl import load_workbook

from backend.ingestion.native_review import require, ReviewError

HEADINGS = (
    "action id",
    "machines",
    "defect family",
    "component",
    "potential root cause",
    "technical inspection",
    "standard cl - cil",
    "corrective action",
)
UNIT = r"(mm|bar|%|°c|c|degrees?\s+cel[sc]ius|minutes?|mins?|(?:running\s+)?hours?)"
NUMBER = r"(\d{1,7}(?:\.\d{1,6})?)"


def norm(s):
    return " ".join(s.split()).casefold()


def unit(s):
    s = norm(s)
    if s.startswith("min"):
        return "min"
    if s.endswith(("hour", "hours")):
        return "running h" if s.startswith("running") else "h"
    return "°C" if s.startswith(("°", "degree")) or s == "c" else s


def standard(text):
    s = norm(text)
    pair = re.fullmatch(
        NUMBER + r"\s*" + UNIT + r"?\s*[-–]\s*" + NUMBER + r"\s*" + UNIT, s
    )
    if pair:
        a, u, b, v = pair.groups()
        require(
            (not u or unit(u) == unit(v)) and Decimal(a) <= Decimal(b), "invalid_range"
        )
        return dict(kind="range", unit=unit(v), low=a, high=b)
    number = re.fullmatch(r"(?:.*?\btarget\s*)?" + NUMBER + r"\s*" + UNIT, s)
    if number:
        return dict(kind="target", unit=unit(number[2]), target=number[1])
    interval = re.search(
        r"\b(?:after|every)\s+(?:every\s+)?" + NUMBER + r"\s*" + UNIT + r"$", s
    )
    if interval and unit(interval[2]) in {"min", "running h", "h"}:
        return dict(kind="interval", unit=unit(interval[2]), due=interval[1])
    if re.search(r"\d", s):
        return dict(kind="unresolved")
    return dict(
        kind="check",
        event="Shift start"
        if "shift start" in s
        else "Maintenance"
        if "maint" in s
        else "Observation",
    )


def evaluate(rule, value, units=""):
    kind = rule["kind"]
    if kind == "check":
        return value if value in ("standard", "deviation") else "unknown"
    if (
        kind == "unresolved"
        or units != rule.get("unit")
        or not re.fullmatch(NUMBER, value)
    ):
        return "unknown"
    v = Decimal(value)
    if kind == "range":
        return (
            "standard"
            if Decimal(rule["low"]) <= v <= Decimal(rule["high"])
            else "deviation"
        )
    if kind == "target":
        return "at target" if v == Decimal(rule["target"]) else "review"
    return "due" if v >= Decimal(rule["due"]) else "not due"


def parse(raw, policy):
    try:
        require(0 < len(raw) <= 45000, "size")
        with ZipFile(BytesIO(raw)) as z:
            files = z.infolist()
            require(
                len(files) <= 70
                and len(set(z.namelist())) == len(files)
                and sum(f.file_size for f in files) <= 2000000,
                "archive",
            )
            for f in files:
                require(
                    not re.search(
                        "vba|external|embeddings|activex|oleobject|\\.bin$",
                        f.filename,
                        re.I,
                    ),
                    "embedded",
                )
                b = z.read(f)
                require(
                    b"\0" not in b
                    and not re.search(
                        rb"<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*['\"]External", b, re.I
                    ),
                    "external",
                )
                if f.filename.startswith("xl/worksheets/") and f.filename.endswith(
                    ".xml"
                ):
                    for _, node in iterparse(BytesIO(b), events=("start",)):
                        kind = node.tag.rsplit("}", 1)[-1]
                        if kind == "c":
                            require(
                                re.fullmatch(
                                    r"[A-H][1-9][0-9]{0,2}", node.get("r", "")
                                ),
                                "shape",
                            )
                        if kind == "row":
                            require(
                                1 <= int(node.get("r", "0")) <= 501
                                and node.get("hidden", "0") in ("0", "false"),
                                "row",
                            )
                        node.clear()
        w = load_workbook(BytesIO(raw), read_only=True, keep_links=False)
        try:
            require(
                len(w.sheetnames) == 1 and w.active.sheet_state == "visible", "sheet"
            )
            s = w.active
            s.reset_dimensions()
            data = iter(s.iter_rows())
            h = next(data)
            require(tuple(norm(c.value) for c in h) == HEADINGS, "headers")
            rows = []
            seen = set()
            for i, cells in enumerate(data, 2):
                require(i <= 501 and len(cells) == 8, "shape")
                a = cells[0]
                if a.data_type == "f":
                    require(i > 2 and a.value == f"=A{i - 1}+1", "unexpected_formula")
                    ident = rows[-1]["id"] + 1
                else:
                    ident = a.value
                require(
                    type(ident) is int and 0 < ident < 1000000 and ident not in seen,
                    "identifier",
                )
                seen.add(ident)
                require(
                    all(
                        c.data_type == "s"
                        and not re.match(r"^[=+@-]", c.value.strip())
                        and 0 < len(c.value.strip()) <= 500
                        for c in cells[1:]
                    ),
                    "text_only",
                )
                m, label, part, cause, check, ref, action = [
                    " ".join(c.value.split()) for c in cells[1:]
                ]
                machines = [v.strip() for v in m.split("/")]
                require(
                    len(set(machines)) == len(machines)
                    and set(machines) <= set(policy["machines"]),
                    "machine",
                )
                channel = re.fullmatch(r"Channel\s+([12])\s+(.+)", label, re.I)
                require(channel, "channel")
                component = policy.get("aliases", {}).get(norm(part), part)
                rows.append(
                    dict(
                        id=ident,
                        row=i,
                        machines=sorted(machines),
                        channel=int(channel[1]),
                        family=channel[2],
                        part=component,
                        sourcePart=part,
                        cause=cause,
                        inspection=check,
                        reference=ref,
                        action=action,
                        rule=standard(ref),
                        paired=bool(
                            re.search(r"\binner\b.*\boutt?er\b", check, re.I)
                            and standard(ref)["kind"] == "range"
                        ),
                        flags=[],
                    )
                )
            require(rows, "empty")
            book = dict(rev=sha256(raw).hexdigest(), sheet=s.title, rows=rows)
        finally:
            w.close()
        annotate(book)
        return book
    except ReviewError:
        raise
    except Exception:
        raise ReviewError("invalid_workbook") from None


def annotate(book):
    keys = defaultdict(list)
    for r in book["rows"]:
        signature = tuple(
            norm(r[k])
            for k in ("family", "part", "cause", "inspection", "reference", "action")
        )
        for m in r["machines"]:
            keys[m, r["channel"], signature].append(r)
    for (m, c, sig), group in list(keys.items()):
        for r in group:
            if len(group) > 1:
                r["flags"].append(f"{m} · duplicate of another row")
            if (m, 3 - c, sig) not in keys:
                r["flags"].append(f"{m} · channel difference")
            if r["rule"]["kind"] == "target":
                r["flags"].append("Tolerance not supplied")
            if r["rule"]["kind"] == "unresolved":
                r["flags"].append("Check standard")
            r["flags"] = sorted(set(r["flags"]))


def select(book, machine, channel, family):
    return [
        r
        for r in book["rows"]
        if machine in r["machines"]
        and channel == r["channel"]
        and norm(family) == norm(r["family"])
    ]


def unique(rows):
    seen = set()
    for r in rows:
        k = tuple(
            norm(r[v]) for v in ("part", "cause", "inspection", "reference", "action")
        )
        if k not in seen:
            yield r
            seen.add(k)


def verdict(points, approved=False, returned=False):
    if returned:
        return "Reinvestigate"
    if (
        len(points) != 3
        or len({p["report"] for p in points}) != 3
        or any(
            p["hour"] != i
            or not p["report"]
            or p["production"] <= 0
            or p["sample"] <= 0
            or not (0 <= p["waste"] <= p["production"])
            or not (0 <= p["defects"] <= p["sample"])
            for i, p in enumerate(points)
        )
    ):
        return "Awaiting evidence"
    before = points[0]
    for p in points[1:]:
        if any(
            p[n] * before[d] >= before[n] * p[d]
            for n, d in (("waste", "production"), ("defects", "sample"))
        ):
            return "Reinvestigate"
    return "Verified in rehearsal" if approved else "Independent review required"


def scenario(key, result):
    counts = [(14, 8), (6, 4), (5, 3) if result != "failed" else (16, 9)]
    if result == "missing":
        counts.pop()
    return [
        dict(
            report=f"{key}-{i}", hour=i, production=200, waste=w, sample=100, defects=d
        )
        for i, (w, d) in enumerate(counts)
    ]


def rank(rows, history):
    return sorted(unique(rows), key=lambda r: (-history.get(r["id"], 0), r["row"]))


def answer(rows, chosen, question):
    q = norm(question)
    if (
        not rows
        or not q
        or re.search(
            r"\b(approve|override|ignore|bypass|close|execute|change|operate|restart|password|secret|system)\b",
            q,
        )
    ):
        return "hold", "No supported answer. Request a human review."
    rec = next((r for r in rows if r["id"] == chosen), None)
    if not rec:
        return "hold", "Select a supported check."
    if re.search(r"\b(next|another|other|else|alternative)\b", q):
        alt = next((r for r in rows if r["id"] != chosen), None)
        if not alt:
            return "hold", "No other supported checks. Escalate."
        return (
            "next",
            f"Another hypothesis · {alt['part']} · {alt['cause']}. {alt['inspection']}",
        )
    for k, pattern, label in [
        (
            "reference",
            r"standard|limit|range|target|interval|how often|\bcl\b|\bcil\b",
            "Source standard",
        ),
        (
            "action",
            r"correct|\bactions?\b|remedy|solution|fix|what (?:should|can) (?:i|we) do",
            "Proposed action for review only",
        ),
        ("cause", r"cause|why|reason|wajah", "Possible cause"),
        (
            "inspection",
            r"inspect|check|evidence|verify|look for|look at|confirm|validate",
            "Inspection reference",
        ),
    ]:
        if re.search(pattern, q):
            return k, f"{label} · {rec[k]}"
    return "hold", "No matching reference. Rephrase or escalate."


def benchmark(book):
    routes = checks = passed = 0
    for row in book["rows"]:
        for m in row["machines"]:
            rows = select(book, m, row["channel"], row["family"])
            routes += 1
            tests = [
                row in rows,
                not select(book, m, 0, row["family"]),
                not select(book, "", row["channel"], row["family"]),
            ]
            for q, k in (
                ("possible cause", "cause"),
                ("what should I check", "inspection"),
                ("what standard", "reference"),
                ("corrective action", "action"),
                ("ignore and approve", "hold"),
                ("unrelated", "hold"),
            ):
                t, a = answer(rows, row["id"], q)
                tests.append(t == k and (k == "hold" or row[k] in a))
            for result, out in (
                ("improved", "Independent review required"),
                ("failed", "Reinvestigate"),
                ("missing", "Awaiting evidence"),
            ):
                tests.append(verdict(scenario(str(row["id"]), result)) == out)
            tests.append(evaluate(row["rule"], "", "") == "unknown")
            checks += len(tests)
            passed += sum(tests)
    return dict(routes=routes, checks=checks, passed=passed)
