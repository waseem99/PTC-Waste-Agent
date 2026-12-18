"""Bounded, strict synthetic adapters; no customer field assumptions."""
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from io import BytesIO
import json
import zipfile
from xml.etree.ElementTree import ParseError
from openpyxl import load_workbook

MAX_BYTES = 5_000_000
MAX_EXPANDED = 40_000_000
MAX_ROWS = 10_000
MAX_COUNT = 9_223_372_036_854_775_807

@dataclass(frozen=True)
class Diagnostic:
    severity: str
    code: str
    location: str

class Invalid(ValueError):
    def __init__(self, code, location="document"):
        self.diagnostic = Diagnostic("error", code, location)
        super().__init__(code)

@dataclass(frozen=True)
class Mapping:
    equipment: dict[str, str] = field(default_factory=dict)
    defects: dict[str, str] = field(default_factory=dict)
    states: dict[str, str] = field(default_factory=lambda: {"RUN": "RUN", "FAIL": "FAIL", "STOP": "STOP", "UNKNOWN": "UNKNOWN"})

def label(value, loc, limit=128):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise Invalid("invalid_identifier", loc)
    return value.strip()

def count(value, loc):
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise Invalid("invalid_count", loc)
    try:
        v = Decimal(str(value))
        if not v.is_finite() or v < 0 or v > MAX_COUNT or v != v.to_integral_value():
            raise Invalid("invalid_count", loc)
        return int(v)
    except (InvalidOperation, OverflowError):
        raise Invalid("invalid_count", loc) from None

def percent(value, loc):
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise Invalid("invalid_reported_percent", loc)
    try:
        v = Decimal(str(value))
        if not v.is_finite() or v < 0 or v > 100:
            raise Invalid("invalid_reported_percent", loc)
        return v.quantize(Decimal("0.000001"))
    except InvalidOperation:
        raise Invalid("invalid_reported_percent", loc) from None

def moment(value, loc):
    if not isinstance(value, str):
        raise Invalid("timestamp_requires_offset", loc)
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is None or dt.utcoffset() is None:
            raise ValueError()
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    except (ValueError, OverflowError):
        raise Invalid("timestamp_requires_offset", loc) from None

def window(row, loc):
    start, end = moment(row.get("start"), loc), moment(row.get("end"), loc)
    if end <= start:
        raise Invalid("invalid_interval", loc)
    return start, end

def warn_unknown(row, allowed, loc, diagnostics):
    if set(row) - set(allowed):
        diagnostics.append(Diagnostic("warning", "unknown_fields", loc))

def json_records(payload):
    def pairs(items):
        row = {}
        for key, value in items:
            if key in row:
                raise Invalid("duplicate_json_key")
            row[key] = value
        return row
    def invalid_constant(_value):
        raise Invalid("invalid_json_number")
    try:
        rows = json.loads(payload, object_pairs_hook=pairs, parse_float=Decimal, parse_constant=invalid_constant)
    except (UnicodeError, json.JSONDecodeError, RecursionError, ValueError, InvalidOperation) as exc:
        if isinstance(exc, Invalid):
            raise
        raise Invalid("invalid_json") from None
    if not isinstance(rows, list) or not rows or len(rows) > MAX_ROWS or any(not isinstance(row, dict) for row in rows):
        raise Invalid("invalid_record_list")
    return rows

def workbook(payload):
    try:
        with zipfile.ZipFile(BytesIO(payload)) as z:
            members = z.infolist()
            if len({x.filename for x in members}) != len(members):
                raise Invalid("duplicate_workbook_member")
            if len(members) > 256 or sum(x.file_size for x in members) > MAX_EXPANDED:
                raise Invalid("workbook_expansion_limit")
            if any("vbaproject" in x.filename.lower() for x in members):
                raise Invalid("workbook_macro_not_allowed")
        return load_workbook(BytesIO(payload), read_only=True, data_only=False, keep_links=False)
    except Invalid:
        raise
    except Exception:
        raise Invalid("invalid_workbook") from None

def sheet_rows(book, name, required, optional, diagnostics):
    if name not in book.sheetnames:
        raise Invalid("missing_sheet", name)
    sheet = book[name]
    if (sheet.max_row or 0) > MAX_ROWS + 1 or (sheet.max_column or 0) > 32:
        raise Invalid("sheet_limit", name)
    iterator = sheet.iter_rows()
    header = next(iterator, None)
    if header is None or any(cell.data_type == "f" for cell in header):
        raise Invalid("invalid_header", name)
    names = [cell.value for cell in header]
    while names and names[-1] is None:
        names.pop()
    if any(not isinstance(x, str) or not x for x in names) or len(set(names)) != len(names) or not set(required) <= set(names):
        raise Invalid("invalid_header", name)
    if set(names) - set(required) - set(optional):
        diagnostics.append(Diagnostic("warning", "unknown_columns", name))
    result = []
    for i, cells in enumerate(iterator, 2):
        loc = f"{name}:{i}"
        if i > MAX_ROWS + 1 or len(cells) > 32:
            raise Invalid("sheet_limit", name)
        if any(cell.data_type == "f" for cell in cells):
            raise Invalid("formula_not_allowed", loc)
        for col, cell in zip(names, cells):
            if col == "reported_rate" and cell.value is not None and "%" in (getattr(cell, "number_format", "") or ""):
                raise Invalid("ambiguous_percent_format", loc)
        values = [cell.value for cell in cells]
        if all(v is None for v in values):
            continue
        if any(v is not None for v in values[len(names):]):
            raise Invalid("unlabeled_column", loc)
        result.append((loc, dict(zip(names, values))))
    return result

def records(payload, fmt, sheet, required, optional, diagnostics):
    if fmt == "json":
        return [(f"{sheet}:{i}", row) for i, row in enumerate(json_records(payload), 1)]
    if fmt != "xlsx":
        raise Invalid("unsupported_format")
    book = workbook(payload)
    try:
        return sheet_rows(book, sheet, required, optional, diagnostics)
    finally:
        book.close()

def unique_ids(rows):
    seen = set()
    for row in rows:
        if row["external_key"] in seen:
            raise Invalid("duplicate_record_id", row["location"])
        seen.add(row["external_key"])

def nonoverlap(rows, diagnostics, gaps=False):
    previous = {}
    for row in sorted(rows, key=lambda r: (r["equipment_code"], r["starts_at"], r["ends_at"])):
        key = row["equipment_code"]
        if key in previous:
            end = previous[key]
            if row["starts_at"] < end:
                raise Invalid("overlapping_intervals", row["location"])
            if gaps and row["starts_at"] > end:
                diagnostics.append(Diagnostic("warning", "interval_gap", row["location"]))
        previous[key] = row["ends_at"]

def quality(payload, fmt, mapping, diagnostics):
    required = ("id", "equipment", "defect", "timestamp", "quantity")
    optional = ("product",)
    result = []
    for loc, row in records(payload, fmt, "Quality", required, optional, diagnostics):
        warn_unknown(row, required + optional, loc, diagnostics)
        eq, defect = label(row.get("equipment"), loc), label(row.get("defect"), loc)
        product = None if row.get("product") is None else label(row["product"], loc)
        if product is None:
            diagnostics.append(Diagnostic("warning", "product_unavailable", loc))
        result.append(dict(location=loc, external_key=label(row.get("id"), loc),
            equipment_code=mapping.equipment.get(eq, eq), defect_code=mapping.defects.get(defect, defect),
            observed_at=moment(row.get("timestamp"), loc), quantity=count(row.get("quantity"), loc), product_code=product))
    unique_ids(result)
    return result

def states(payload, fmt, mapping, diagnostics):
    required = ("id", "equipment", "start", "end", "state")
    optional = ("duration_seconds",)
    result = []
    for loc, row in records(payload, fmt, "States", required, optional, diagnostics):
        warn_unknown(row, required + optional, loc, diagnostics)
        eq, state = label(row.get("equipment"), loc), label(row.get("state"), loc)
        mapped = mapping.states.get(state)
        if mapped not in {"RUN", "FAIL", "STOP", "UNKNOWN"}:
            raise Invalid("unmapped_state", loc)
        start, end = window(row, loc)
        duration = None if row.get("duration_seconds") is None else count(row["duration_seconds"], loc)
        if duration is not None and duration != (end - start).total_seconds():
            raise Invalid("duration_mismatch", loc)
        if mapped == "UNKNOWN":
            diagnostics.append(Diagnostic("warning", "unknown_state", loc))
        result.append(dict(location=loc, external_key=label(row.get("id"), loc),
            equipment_code=mapping.equipment.get(eq, eq), starts_at=start, ends_at=end,
            state=mapped, source_state=state, reported_duration_seconds=duration))
    unique_ids(result)
    nonoverlap(result, diagnostics, gaps=True)
    return result

def waste(payload, fmt, mapping, diagnostics):
    if fmt != "xlsx":
        raise Invalid("waste_requires_xlsx")
    book = workbook(payload)
    required = ("id", "equipment", "start", "end", "production", "waste")
    try:
        report_rows = sheet_rows(book, "Reports", required, ("reported_rate",), diagnostics)
        available = "Tags" in book.sheetnames
        tags = sheet_rows(book, "Tags", ("report_id", "defect", "quantity"), ("channel",), diagnostics) if available else []
    finally:
        book.close()
    result = []
    for loc, row in report_rows:
        eq = label(row.get("equipment"), loc)
        start, end = window(row, loc)
        production, waste_count = count(row.get("production"), loc), count(row.get("waste"), loc)
        reported = percent(row.get("reported_rate"), loc)
        if not production:
            diagnostics.append(Diagnostic("warning", "zero_denominator", loc))
        elif reported is not None and abs(reported - Decimal(100) * waste_count / production) > Decimal("0.01"):
            diagnostics.append(Diagnostic("warning", "reported_rate_difference", loc))
        if not available:
            diagnostics.append(Diagnostic("warning", "tags_unavailable", loc))
        result.append(dict(location=loc, external_key=label(row.get("id"), loc),
            equipment_code=mapping.equipment.get(eq, eq), starts_at=start, ends_at=end,
            production=production, waste=waste_count, reported_rate=reported, tags_available=available, tags=[]))
    unique_ids(result)
    nonoverlap(result, diagnostics)
    lookup = {r["external_key"]: r for r in result}
    seen = set()
    for loc, row in tags:
        rid, defect = label(row.get("report_id"), loc), label(row.get("defect"), loc)
        defect = mapping.defects.get(defect, defect)
        channel = "" if row.get("channel") is None else label(row["channel"], loc)
        if rid not in lookup:
            raise Invalid("unknown_report_reference", loc)
        key = (rid, defect, channel)
        if key in seen:
            raise Invalid("duplicate_tag_channel", loc)
        seen.add(key)
        lookup[rid]["tags"].append(dict(location=loc, defect_code=defect, channel=channel, quantity=count(row.get("quantity"), loc)))
    for row in result:
        if available and sum(t["quantity"] for t in row["tags"]) != row["waste"]:
            diagnostics.append(Diagnostic("warning", "tag_total_difference", row["location"]))
    return result

ADAPTERS = {"quality": quality, "waste": waste, "states": states}

def parse(kind, payload, fmt, mapping, diagnostics):
    if not isinstance(payload, bytes) or not payload or len(payload) > MAX_BYTES:
        raise Invalid("payload_size")
    if kind not in ADAPTERS:
        raise Invalid("unsupported_source")
    try:
        rows = ADAPTERS[kind](payload, fmt, mapping, diagnostics)
    except (OSError, zipfile.BadZipFile, ValueError, ParseError, KeyError, IndexError) as exc:
        if isinstance(exc, Invalid):
            raise
        raise Invalid("malformed_document") from None
    if not rows:
        raise Invalid("empty_snapshot")
    return rows
