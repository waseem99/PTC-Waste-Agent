"""Read a revision of the multi-sheet library offline. Never issue instructions."""

import json
import re
from collections import Counter
from hashlib import sha256
from io import BytesIO
from zipfile import ZipFile

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string
from xml.etree.ElementTree import iterparse

from backend.ingestion.native_review import (
    MAX_BYTES,
    MAX_EXPANDED,
    ReviewError,
    count,
    number,
    require,
    text,
)
from backend.intelligence.common import digest

SHEETS = {
    "Technical Action Library": (
        "actions",
        "Action ID|Machines|Equipment|Defect family|Component|Potential root cause|Technical inspection|Detailed corrective action|Verification|Approval status",
    ),
    "Defect Mapping": (
        "mappings",
        "Machine|Equipment|Channel|Exact reject tag|Source count (not line-specific)|Source share (not line-specific)|Priority|Action IDs",
    ),
    "Defect Correlations": (
        "pairs",
        "Simultaneous defects|Common suspected system|Investigation priority",
    ),
    "Event Correlations": (
        "events",
        "Event|Potential technical reason|AI investigation",
    ),
    "Process Parameters": ("parameters", "System|Required parameters"),
    "AI Closure Rules": ("rules", "Condition|AI response"),
    "Read Me": ("notes", "Topic|Guidance"),
}


def read_cells(raw):
    require(0 < len(raw) <= MAX_BYTES, "payload_size")
    with ZipFile(BytesIO(raw)) as z:
        entries = z.infolist()
        require(
            len(entries) <= 256
            and len({e.filename for e in entries}) == len(entries)
            and sum(e.file_size for e in entries) <= MAX_EXPANDED,
            "workbook_limit",
        )
        for e in entries:
            require(
                not re.search(
                    "vbaproject|externallink|embedding|activex", e.filename, re.I
                ),
                "unsafe_workbook",
            )
            if e.filename.startswith("xl/worksheets/") and e.filename.endswith(".xml"):
                with z.open(e) as stream:
                    for _, node in iterparse(stream, events=("start",)):
                        if node.tag.rsplit("}", 1)[-1] == "c":
                            coordinate = re.fullmatch(
                                r"([A-Z]{1,3})([1-9][0-9]{0,4})", node.get("r", "")
                            )
                            require(
                                coordinate
                                and column_index_from_string(coordinate[1]) <= 64
                                and int(coordinate[2]) <= 10000,
                                "sheet_limit",
                            )
                        if node.tag.rsplit("}", 1)[-1] == "row":
                            require(0 < int(node.get("r", "0")) <= 10000, "sheet_limit")
                        node.clear()
    book = load_workbook(
        BytesIO(raw), read_only=True, keep_links=False, data_only=False
    )
    try:
        require(set(book.sheetnames) == set(SHEETS), "library_sheets")
        for tab, (key, header) in SHEETS.items():
            sh = book[tab]
            cols = header.split("|")
            require(
                sh.sheet_state == "visible"
                and sh.max_row <= 10000
                and sh.max_column <= 64,
                "sheet_limit",
            )
            # Ignore understated worksheet dimensions, but reject oversized coordinates
            # before openpyxl allocates sparse placeholders for a cell.
            sh.reset_dimensions()
            rows = iter(sh.rows)
            names = [c.value for c in next(rows)]
            require(sorted(names) == sorted(cols), "library_header")
            indices = [names.index(x) for x in cols]
            found = False
            for i, row in enumerate(rows, 2):
                require(i <= 10000, "sheet_limit")
                if all(c.value is None for c in row):
                    continue
                require(
                    len(row) == len(cols)
                    and all(c.data_type not in {"f", "e"} for c in row),
                    "library_cell",
                )
                found = True
                yield key, i, [row[j].value for j in indices]
            require(found, "empty_library_sheet")
    finally:
        book.close()


def parse_book(raw):
    try:
        return _parse(raw)
    except ReviewError:
        raise
    except Exception:
        raise ReviewError("invalid_library_workbook") from None


def _parse(raw):
    sections = {name: {} for name, _ in SHEETS.values()}
    origin = {}
    distribution = {}
    used = Counter()
    for key, i, row in read_cells(raw):
        if key == "mappings":
            machine, eq = text(row[0]), text(row[1])
            ch = str(count(row[2])) if type(row[2]) in (int, float) else text(row[2])
            tag = text(row[3])
            match = re.match(r"Channel\s+(\d+)\b", tag, re.I)
            require(
                ch.isdecimal() and int(ch) > 0 and (not match or match[1] == ch),
                "channel_conflict",
            )
            qty, share = count(row[4]), number(row[5])
            require(
                share <= 1 and re.fullmatch(r"P[1-9]\d?", text(row[6])),
                "invalid_priority_or_share",
            )
            ident = json.dumps([machine, eq, ch, tag], ensure_ascii=False)
            refs = [text(x) for x in text(row[7], 32000).split(",")]
            require(len(set(refs)) == len(refs), "duplicate_action_link")
            for ref in refs:
                action = sections["actions"].get(ref)
                require(
                    action
                    and machine in action["machines"]
                    and eq == action["equipment"],
                    "invalid_action_link",
                )
            used.update(refs)
            ref_key = (eq, ch, tag)
            require(
                distribution.setdefault(ref_key, (qty, share)) == (qty, share),
                "inconsistent_reference",
            )
            record = dict(
                machine=machine,
                equipment=eq,
                channel=ch,
                tag=tag,
                count=qty,
                share=str(share),
                priority=row[6],
                actions=refs,
            )
        else:
            values = [text(v, 4000, multiline=True) for v in row]
            ident = values[0]
            if key == "actions":
                require(
                    re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", ident), "invalid_action_id"
                )
                machines = sorted(text(m) for m in values[1].split("/"))
                require(len(machines) == len(set(machines)), "duplicate_machine")
                record = dict(
                    machines=machines,
                    equipment=values[2],
                    family=values[3],
                    component=values[4],
                    hypothesis=values[5],
                    inspection=values[6],
                    action=values[7],
                    verification=values[8],
                    supplied_status=values[9],
                )
            else:
                record = values[1:]
        require(ident not in sections[key], "duplicate_library_key")
        sections[key][ident] = record
        origin.setdefault(key, {})[ident] = i
    summary = {k: len(v) for k, v in sections.items()}
    summary.update(
        links=sum(used.values()),
        unmapped_actions=len(set(sections["actions"]) - set(used)),
        reference_tags=len(distribution),
        reference_count=sum(x[0] for x in distribution.values()),
        executable=0,
    )
    return dict(
        version="action-book-v3",
        sha256=sha256(raw).hexdigest(),
        fingerprint=digest(sections),
        sections=sections,
        origin=origin,
        summary=summary,
    )


def changes(old, new):
    diff = {}
    for key, b in new["sections"].items():
        a = old["sections"].get(key, {}) if old else {}
        diff[key] = dict(
            added=sorted(b.keys() - a.keys()),
            removed=sorted(a.keys() - b.keys()),
            changed=sorted(k for k in a.keys() & b.keys() if a[k] != b[k]),
        )
    return diff


if __name__ == "__main__":
    import argparse
    from pathlib import Path

    from backend.ingestion.action_review import save_private

    cli = argparse.ArgumentParser(
        description="Offline review only. Keep source files and results private."
    )
    cli.add_argument("book", type=Path)
    cli.add_argument("--previous", type=Path)
    cli.add_argument("--out", type=Path)
    args = cli.parse_args()

    def read(path):
        require(path.stat().st_size <= MAX_BYTES, "payload_size")
        return parse_book(path.read_bytes())

    package = read(args.book)
    delta = changes(read(args.previous) if args.previous else None, package)
    if args.out:
        save_private(dict(package, changes=delta), args.out)
    print(
        json.dumps(
            dict(
                summary=package["summary"],
                delta={
                    k: {op: len(rows) for op, rows in v.items()}
                    for k, v in delta.items()
                },
            )
        )
    )
