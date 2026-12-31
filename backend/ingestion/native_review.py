"""Offline native-source reconciliation. No tenant connections or operational DB writes.

All layout names, equipment aliases and calendar settings are supplied in a private
manifest. The staging store is deliberately separate from runtime source_heads.
"""
from __future__ import annotations

import argparse
import csv
from collections import Counter, defaultdict
from datetime import datetime, timedelta, time, timezone
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from io import BytesIO, StringIO
import json
from pathlib import Path
import sqlite3
import sys
import zipfile
from zoneinfo import ZoneInfo

from openpyxl import load_workbook
from openpyxl.utils.cell import column_index_from_string

MAX_BYTES = 5_000_000
MAX_EXPANDED = 40_000_000
MAX_ROWS = 10_000
MAX_COUNT = 9_223_372_036_854_775_807
MAX_SOURCES = 2000
VERSION = "native-review-v1"
RATE_VERSION = "good-plus-rejected-v1"
REVIEW_DATABASE_ID = 0x57525631
KINDS = ("waste", "states", "catalogue")


class ReviewError(ValueError):
    """Machine-readable error only; no customer values in error messages."""


def require(ok, code):
    if not ok:
        raise ReviewError(code)


def digest(value):
    return sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def count(value):
    require(type(value) in (int, float, Decimal), "invalid_count")
    try:
        d = Decimal(str(value))
        require(d.is_finite() and 0 <= d <= MAX_COUNT and d == d.to_integral_value(), "invalid_count")
        return int(d)
    except InvalidOperation:
        raise ReviewError("invalid_count") from None


def text(value, limit=255, blank=False, multiline=False):
    require(isinstance(value, str), "invalid_text")
    value = value.strip()
    require((blank or bool(value)) and len(value) <= limit and all(c.isprintable() or c=="\u00a0" or (multiline and c in "\n\r\t") for c in value), "invalid_text")
    return value


def number(value):
    require(type(value) in (int, float, Decimal), "invalid_numeric")
    try:
        d = Decimal(str(value))
        require(d.is_finite() and d >= 0, "invalid_numeric")
        return d
    except InvalidOperation:
        raise ReviewError("invalid_numeric") from None


def fraction(n, d):
    return None if not d else Decimal(n) / Decimal(d)


def as_percent(value):
    return None if value is None else str((100 * value).quantize(Decimal("0.000001")))


def reconcile_rate(cached, expected):
    # Explicit divide-by-zero is unknown, not zero; other Excel errors are rejected.
    if expected is None:
        require(cached is None or cached == "#DIV/0!", "zero_denominator_rate")
        return None
    val = number(cached)
    require(abs(val - expected) <= Decimal("0.00000001"), "reported_rate_mismatch")
    return as_percent(val)


def stamp(value, zone):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            raise ReviewError("invalid_timestamp") from None
    require(isinstance(value, datetime), "invalid_timestamp")
    if value.tzinfo is None:
        require(zone is not None, "missing_timestamp_offset")
        # Refuse ambiguous/nonexistent DST local times rather than guessing.
        a, b = value.replace(tzinfo=zone, fold=0), value.replace(tzinfo=zone, fold=1)
        require(a.utcoffset() == b.utcoffset(), "ambiguous_local_time")
        value = a
    return value.astimezone(timezone.utc)


def iso(value):
    return value.isoformat()


def period(start, end, zone, hour):
    a, b = stamp(start, zone), stamp(end, zone)
    local_a, local_b = a.astimezone(zone), b.astimezone(zone)
    require(local_a.time() == time(hour) and local_b.time() == time(hour)
            and local_b.date() - local_a.date() == timedelta(days=1), "invalid_production_day")
    return a, b


def workbook(raw):
    require(0 < len(raw) <= MAX_BYTES, "payload_size")
    try:
        with zipfile.ZipFile(BytesIO(raw)) as z:
            entries = z.infolist()
            require(len(entries) <= 256 and sum(e.file_size for e in entries) <= MAX_EXPANDED, "workbook_expansion_limit")
            require(not any("vbaproject" in e.filename.lower() or "externallink" in e.filename.lower()
                            for e in entries), "workbook_unsafe_parts")
        return load_workbook(BytesIO(raw), read_only=True, data_only=True, keep_links=False)
    except ReviewError:
        raise
    except Exception:
        raise ReviewError("invalid_workbook") from None


def row_at(rows, cell):
    from openpyxl.utils.cell import coordinate_from_string
    col, n = coordinate_from_string(cell)
    return rows[n - 1][column_index_from_string(col) - 1]


def sheet_rows(book, name):
    require(name in book.sheetnames, "missing_sheet")
    sh = book[name]
    require(sh.max_column <= 64 and sh.max_row <= MAX_ROWS, "sheet_limit")
    return list(sh.values)


def record_id(kind, *parts):
    return digest([kind, *parts])


def parse_waste(raw, item, layout, zone, hour):
    return _waste_sheets(raw, item, layout, zone, lambda a, b: period(a, b, zone, hour))


def hourly_waste_rows(raw, item, layout, zone, *, unit, revision, previous_revision):
    """Adapt an explicitly mapped export to mixed review rows, outside daily staging.

    The caller supplies the source revision chain and sends all rows together
    through build_review for scope, replay, correction and coverage checks.
    """
    def hourly_period(start, end):
        require(":" in start and ":" in end, "missing_hourly_time")
        a, b = stamp(start.strip(), zone), stamp(end.strip(), zone)
        require(b - a == timedelta(hours=1) and not (a.minute or a.second or a.microsecond),
                "invalid_hourly_range")
        return a, b

    expected = {k: iso(stamp(item[k], None)) for k in ("start", "end")}
    facts, warnings = _waste_sheets(raw, {**item, **expected}, layout, zone, hourly_period)
    tags = defaultdict(dict)
    for tag in facts["waste_tags"]:
        # A label can occur under multiple modules. Preserve the pair's identity.
        tags[tag["report_id"]][digest([tag["module"], tag["tag"]])] = tag["quantity"]
    rows = []
    for report in facts["waste_reports"]:
        require(report["unit"] == text(unit, 128), "hourly_unit_mismatch")
        record = {"equipment_id": report["equipment"], "source_id": text(item["key"], 128),
                  "start": report["start"], "end": report["end"], "good": report["production"],
                  "partial": report["partial_waste"], "tags": tags[report["id"]]}
        rows.append({"revision": revision, "previous_revision": previous_revision, "record": record})
    return rows, warnings


def _waste_sheets(raw, item, layout, zone, read_period):
    out, tags, warnings = [], [], Counter()
    book = workbook(raw)
    try:
        mappings = item["equipment_by_sheet"]
        require(set(book.sheetnames) == set(mappings), "unexpected_waste_sheets")
        for sheet, config in mappings.items():
            eq = text(config["equipment"], 128)
            rows = sheet_rows(book, sheet)
            cells = layout["cells"]
            def get(name):
                return row_at(rows, cells[name])
            for coord, value in layout["labels"].items():
                require(row_at(rows, coord) == value, "waste_layout_mismatch")
            source_machine = text(get("machine"), 128)
            require(source_machine == config["source_machine"], "machine_alias_mismatch")
            raw_period = text(get("period"), 128).split(layout["period_separator"])
            require(len(raw_period) == 2, "invalid_period")
            a, b = read_period(*raw_period)
            require(iso(a) == item["start"] and iso(b) == item["end"], "source_window_mismatch")
            good, waste, partial = (count(get(name)) for name in ("production", "waste", "partial"))
            require(good + waste <= MAX_COUNT and good + partial <= MAX_COUNT, "count_overflow")
            w_rate = fraction(waste, good + waste) if good else None
            p_rate = fraction(partial, good + partial) if good else None
            require(good or not (waste or partial), "zero_production_nonzero_rejects")
            reported_waste = reconcile_rate(get("waste_rate"), w_rate)
            reported_partial = reconcile_rate(get("partial_rate"), p_rate)
            rid = record_id("waste", eq, iso(a), iso(b))
            tag_sum, seen, cumulative = 0, set(), 0
            columns = layout["tags"]["columns"]
            positions = {k:column_index_from_string(v)-1 for k,v in columns.items()}
            header_row = layout["tags"]["header_row"]
            for col, expected in layout["tags"]["headers"].items():
                require(rows[header_row - 1][column_index_from_string(col)-1] == expected, "tag_header_mismatch")
            for n in range(header_row+1, min(layout["tags"]["last_row"], len(rows))+1):
                row = rows[n-1]
                v = {key:row[pos] for key,pos in positions.items()}
                identity = [v["module"], v["tag"], v["quantity"]]
                if identity[0] is None and identity[1] is None and identity[2] in (None, 0):
                    # Exporters may insert a blank zero-count placeholder in an empty table.
                    continue
                module = text(v["module"], 128)
                raw_label = v["tag"]
                require(isinstance(raw_label,str),"invalid_text")
                # Preserve legacy encoded C1 controls as explicit escape sequences for review.
                # Such labels must be manually mapped before any production master is created.
                escaped = "".join(f"\\u{ord(c):04x}" if 0x80<=ord(c)<=0x9f else c for c in raw_label)
                if escaped!=raw_label:
                    warnings["tag_encoding_review"]+=1
                label = text(escaped)
                qty = count(v["quantity"])
                key = (module, label)
                require(key not in seen, "duplicate_tag")
                seen.add(key)
                tag_sum += qty
                require(tag_sum <= MAX_COUNT, "count_overflow")
                cumulative += qty
                if "share" in v:
                    reconcile_rate(v["share"], fraction(qty, partial))
                if "rate" in v:
                    reconcile_rate(v["rate"], fraction(qty, good + partial))
                if "cumulative" in v:
                    reconcile_rate(v["cumulative"], fraction(cumulative, good + partial))
                tags.append(dict(id=record_id("tag", rid, module, label), report_id=rid,
                    module=module, tag=label, raw_tag=raw_label, quantity=qty, sheet=sheet, row=n,
                    rate_percent=as_percent(fraction(qty, good + partial)) if good else None))
            require(tag_sum == partial, "partial_tag_total_mismatch")
            if not good:
                warnings["zero_production"] += 1
            if partial > waste:
                warnings["partial_exceeds_total_waste"] += 1
            out.append(dict(id=rid, equipment=eq, source_machine=source_machine,
                start=iso(a), end=iso(b), source_day=a.astimezone(zone).date().isoformat(),
                production=good, waste=waste, partial_waste=partial, unit=config.get("unit"),
                waste_denominator=good+waste, partial_denominator=good+partial,
                waste_percent=as_percent(w_rate), partial_percent=as_percent(p_rate),
                reported_waste_percent=reported_waste, reported_partial_percent=reported_partial,
                definition=RATE_VERSION, sheet=sheet, row=int(layout["summary_row"])))
    finally:
        book.close()
    require(bool(out), "empty_snapshot")
    return {"waste_reports":out, "waste_tags":tags}, warnings


def parse_states(raw, item, layout, zone, hour):
    out, warnings = [], Counter()
    book = workbook(raw)
    try:
        sheet = layout["sheet"]
        rows = sheet_rows(book, sheet)
        a,b=period(row_at(rows,layout["start_cell"]),row_at(rows,layout["end_cell"]),zone,hour)
        require(iso(a)==item["start"] and iso(b)==item["end"], "source_window_mismatch")
        windows=layout["shift_windows"]
        ranges=sorted((v[0],v[1],k) for k,v in windows.items())
        require(bool(ranges) and ranges[0][0]==0 and ranges[-1][1]==24
                and all(type(lo) is int and type(hi) is int and 0<=lo<hi<=24 for lo,hi,_ in ranges)
                and all(x[1]==y[0] for x,y in zip(ranges,ranges[1:])), "invalid_shift_calendar")
        local_anchor=a.astimezone(zone).replace(tzinfo=None)
        shift_bounds={k:(stamp(local_anchor+timedelta(hours=lo),zone),stamp(local_anchor+timedelta(hours=hi),zone))
                      for lo,hi,k in ranges}
        n=layout["header_row"]
        header=rows[n-1]
        require(len(set(header))==len(header), "duplicate_state_header")
        cols={}
        for key, label in layout["columns"].items():
            require(label in header, "state_header_mismatch")
            cols[key]=header.index(label)
        for rn,row in enumerate(rows[n:],n+1):
            if all(x is None or x=="" for x in row):
                continue
            v={key:row[pos] for key,pos in cols.items()}
            line, machine=text(v["line"],128),text(v["machine"],128)
            key=json.dumps([line,machine],ensure_ascii=False,separators=(",",":"))
            require(key in item["equipment_by_pair"], "unmapped_equipment")
            eq=text(item["equipment_by_pair"][key],128)
            left,right=stamp(v["start"],zone),stamp(v["end"],zone)
            require(a<=left<right<=b, "state_outside_window")
            seconds=int((right-left).total_seconds())
            require((right-left).total_seconds()==seconds, "state_subsecond_duration")
            mins=number(v["duration_minutes"])
            require(abs(mins*60-Decimal(seconds))<=Decimal("0.31"),"state_duration_mismatch")
            category=text(v["category"],128)
            require(category in layout["category_map"],"unknown_state_category")
            classification=layout["category_map"][category]
            require(classification in ("RUN","PLANNED","UNPLANNED","UNKNOWN"),"invalid_classification")
            raw_failure=text(v["failure"],128)
            require(raw_failure in layout["failure_values"],"invalid_failure_flag")
            failure=layout["failure_values"][raw_failure]
            require(type(failure) is bool,"invalid_failure_flag")
            shift=count(v["shift"])
            require(str(shift) in layout["shift_windows"],"invalid_shift")
            local=left.astimezone(zone)
            source_day=(local-timedelta(hours=hour)).date()
            given_day=v["production_day"]
            require(isinstance(given_day,datetime) and given_day.date()==source_day,"production_day_mismatch")
            shift_start,shift_end=shift_bounds[str(shift)]
            require(shift_start<=left<shift_end,"shift_mismatch")
            shift_slices={}
            for k,(sl,sr) in shift_bounds.items():
                span=max(0,int((min(right,sr)-max(left,sl)).total_seconds()))
                if span:
                    shift_slices[k]=span
            require(sum(shift_slices.values())==seconds,"shift_duration_mismatch")
            out.append(dict(id=record_id("state",eq,iso(left),iso(right)), equipment=eq, source_line=line,
                source_machine=machine,start=iso(left),end=iso(right),duration_seconds=seconds,
                reported_duration_minutes=str(mins),category=category,classification=classification,
                source_state=text(v["state"]),description=text(v.get("description") or "",512,blank=True,multiline=True),
                comment=text(v.get("comment") or "",4096,blank=True,multiline=True),process_failure_flag=failure,
                shift=shift,shift_slices=shift_slices,window_start=iso(a),window_end=iso(b),
                source_day=source_day.isoformat(),sheet=sheet,row=rn))
        require(bool(out),"empty_snapshot")
        groups=defaultdict(list)
        for row in out:
            groups[row["equipment"]].append(row)
        for intervals in groups.values():
            cursor=iso(a)
            for row in sorted(intervals,key=lambda x:x["start"]):
                require(row["start"]>=cursor,"overlapping_intervals")
                if row["start"]>cursor:
                    warnings["state_gap"]+=1
                cursor=row["end"]
            if cursor!=iso(b):
                warnings["state_gap"]+=1
    finally:
        book.close()
    return {"machine_intervals":out},warnings


def parse_catalogue(raw, item, layout):
    require(0<len(raw)<=MAX_BYTES,"payload_size")
    try:
        fp=StringIO(raw.decode("utf-8-sig"),newline="")
        first=fp.readline()
        require(first.startswith(layout["metadata_prefix"]),"catalogue_metadata_missing")
        rdr=csv.DictReader(fp)
        required=layout["columns"]
        require(rdr.fieldnames is not None and len(set(rdr.fieldnames))==len(rdr.fieldnames)
                and set(required.values())<=set(rdr.fieldnames),"catalogue_header_mismatch")
        out,ids,definitions=[],set(),set()
        warnings=Counter()
        for n,row in enumerate(rdr,3):
            require(n<=MAX_ROWS+2 and None not in row,"catalogue_row_limit_or_shape")
            v={k:row[c] for k,c in required.items()}
            external=text(v["id"],128)
            require(external not in ids,"duplicate_catalogue_id")
            ids.add(external)
            title=text(v["title"],multiline=True)
            fault, material, category=(text(v[k]) for k in ("fault","material","category"))
            key=tuple(x.casefold() for x in (title,fault,material,category))
            if key in definitions:
                warnings["duplicate_catalogue_definition"]+=1
            definitions.add(key)
            out.append(dict(id=record_id("catalogue",item["key"],external),external_id=external,
                title=title,fault=fault,material=material,category=category,
                created_at=iso(stamp(v["created"],None)),row=n))
        require(bool(out),"empty_snapshot")
        return {"defect_catalogue":out},warnings
    except UnicodeError:
        raise ReviewError("invalid_catalogue_encoding") from None


SCHEMA = """
CREATE TABLE IF NOT EXISTS review_settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_versions (
  source_key TEXT NOT NULL, revision TEXT NOT NULL, kind TEXT NOT NULL,
  payload_sha TEXT NOT NULL, manifest_sha TEXT NOT NULL,
  PRIMARY KEY (source_key,revision)
);
CREATE TABLE IF NOT EXISTS source_heads (
  source_key TEXT PRIMARY KEY, revision TEXT NOT NULL,
  FOREIGN KEY (source_key,revision) REFERENCES source_versions(source_key,revision)
);
CREATE TABLE IF NOT EXISTS staging_facts (
  source_key TEXT NOT NULL, revision TEXT NOT NULL,
  collection TEXT NOT NULL, record_id TEXT NOT NULL, body TEXT NOT NULL,
  PRIMARY KEY (source_key,revision,collection,record_id),
  FOREIGN KEY (source_key,revision) REFERENCES source_versions(source_key,revision)
);
CREATE TABLE IF NOT EXISTS staging_warnings (
  source_key TEXT NOT NULL, revision TEXT NOT NULL, code TEXT NOT NULL, count INTEGER NOT NULL,
  PRIMARY KEY(source_key,revision,code),
  FOREIGN KEY(source_key,revision) REFERENCES source_versions(source_key,revision)
);
CREATE VIEW IF NOT EXISTS current_facts AS
  SELECT f.source_key,f.revision,f.collection,f.record_id,f.body
  FROM staging_facts f JOIN source_heads h USING(source_key,revision);
CREATE VIEW IF NOT EXISTS current_warnings AS
  SELECT w.* FROM staging_warnings w JOIN source_heads h USING(source_key,revision);
"""


def load_manifest(path):
    try:
        require(path.stat().st_size<=1_000_000,"manifest_size")
        doc=json.loads(path.read_text(encoding="utf-8"))
        require(isinstance(doc,dict) and doc.get("version")==VERSION,"invalid_manifest")
        zone=ZoneInfo(doc["timezone"])
        hour=doc["day_start_hour"]
        require(type(hour) is int and 0<=hour<=23,"invalid_day_start")
        require(isinstance(doc["sources"],list) and 0<len(doc["sources"])<=MAX_SOURCES,"source_limit")
        keys=[text(x["key"],256) for x in doc["sources"]]
        require(len(keys)==len(set(keys)),"duplicate_source_key")
        return doc,zone,hour
    except (OSError,KeyError,TypeError,ValueError) as exc:
        if isinstance(exc,ReviewError):
            raise
        raise ReviewError("invalid_manifest") from None


def active(conn, collection):
    return [json.loads(x[0]) for x in conn.execute("SELECT body FROM current_facts WHERE collection=?",(collection,))]


def validate_current(conn):
    # Separate-machine timeline overlap across logical files cannot double count.
    for collection in ("waste_reports","machine_intervals"):
        rows=active(conn,collection)
        previous={}
        for row in sorted(rows,key=lambda x:(x["equipment"],x["start"],x["end"])):
            key=row["equipment"]
            require(key not in previous or previous[key]<=row["start"],"cross_source_overlap")
            previous[key]=row["end"]
    for collection in ("waste_tags","defect_catalogue"):
        duplicate=conn.execute("SELECT 1 FROM current_facts WHERE collection=? GROUP BY record_id HAVING COUNT(*)>1 LIMIT 1",(collection,)).fetchone()
        require(duplicate is None,"cross_source_duplicate")


def stage(manifest, database):
    doc,zone,hour=load_manifest(manifest)
    root=manifest.parent.resolve()
    # The local manifest root is the only permitted file-read scope.
    database=database.resolve()
    require(database.is_relative_to(root),"database_outside_review_root")
    require(database!=manifest.resolve(),"invalid_database_path")
    # An existing operational SQLite database must never be changed by this tool.
    conn=sqlite3.connect(database)
    status=Counter()
    try:
        app_id=conn.execute("PRAGMA application_id").fetchone()[0]
        objects=conn.execute("SELECT COUNT(*) FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").fetchone()[0]
        require(app_id==REVIEW_DATABASE_ID or (app_id==0 and objects==0),"not_review_database")
        database.chmod(0o600)
        conn.execute("PRAGMA foreign_keys=ON")
        conn.executescript(SCHEMA)
        conn.execute(f"PRAGMA application_id={REVIEW_DATABASE_ID}")
        conn.execute("BEGIN IMMEDIATE")
        calendar=digest([VERSION,doc["timezone"],hour])
        saved=conn.execute("SELECT value FROM review_settings WHERE key='calendar'").fetchone()
        require(not saved or saved[0]==calendar,"review_calendar_conflict")
        conn.execute("INSERT OR IGNORE INTO review_settings VALUES('calendar',?)",(calendar,))
        for item in doc["sources"]:
            kind=item["kind"]
            require(kind in KINDS,"unsupported_source")
            source_key=text(item["key"],256)
            path=(root/item["path"]).resolve()
            require(path.is_relative_to(root) and path!=database and path.is_file(),"source_outside_review_root")
            require(0<path.stat().st_size<=MAX_BYTES,"payload_size")
            raw=path.read_bytes()
            payload_sha=sha256(raw).hexdigest()
            layout=doc["layouts"][kind]
            content={k:v for k,v in item.items() if k not in ("path","previous_revision")}
            config_sha=digest([VERSION,doc["timezone"],hour,layout,content])
            revision=digest([payload_sha,config_sha])
            head=conn.execute("SELECT revision FROM source_heads WHERE source_key=?",(source_key,)).fetchone()
            earlier=conn.execute("SELECT kind FROM source_versions WHERE source_key=? AND revision=?",(source_key,revision)).fetchone()
            if earlier:
                require(earlier[0]==kind,"source_kind_conflict")
                status["replayed"]+=1
                continue
            require((head[0] if head else None)==item.get("previous_revision"),"stale_predecessor")
            if head:
                prior_kind=conn.execute("SELECT kind FROM source_versions WHERE source_key=? AND revision=?",(source_key,head[0])).fetchone()[0]
                require(prior_kind==kind,"source_kind_conflict")
            if kind=="waste":
                facts,warnings=parse_waste(raw,item,layout,zone,hour)
            elif kind=="states":
                facts,warnings=parse_states(raw,item,layout,zone,hour)
            else:
                facts,warnings=parse_catalogue(raw,item,layout)
            conn.execute("INSERT INTO source_versions VALUES(?,?,?,?,?)",(source_key,revision,kind,payload_sha,config_sha))
            for collection,rows in facts.items():
                conn.executemany("INSERT INTO staging_facts VALUES(?,?,?,?,?)",
                    [(source_key,revision,collection,row["id"],json.dumps(row,ensure_ascii=True,sort_keys=True)) for row in rows])
            conn.executemany("INSERT INTO staging_warnings VALUES(?,?,?,?)",
                [(source_key,revision,code,n) for code,n in warnings.items()])
            conn.execute("INSERT INTO source_heads VALUES(?,?) ON CONFLICT(source_key) DO UPDATE SET revision=excluded.revision",
                         (source_key,revision))
            status["accepted"]+=1
        validate_current(conn)
        result=summary(conn)
        conn.commit()
        return dict(result,run=dict(status))
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()


def summary(conn):
    counts=dict(conn.execute("SELECT collection,COUNT(*) FROM current_facts GROUP BY collection"))
    warnings=dict(conn.execute("SELECT code,SUM(count) FROM current_warnings GROUP BY code"))
    waste=active(conn,"waste_reports")
    intervals=active(conn,"machine_intervals")
    waste_days={(r["equipment"],r["source_day"]) for r in waste}
    state_days={(r["equipment"],r["source_day"]) for r in intervals}
    # Return aggregate diagnostics only; no client codes, paths, raw records or values.
    return dict(mode="offline-review",metric_definition=RATE_VERSION,
        source_count=conn.execute("SELECT COUNT(*) FROM source_heads").fetchone()[0],
        revision_count=conn.execute("SELECT COUNT(*) FROM source_versions").fetchone()[0],
        records=counts,warnings=warnings,waste_machine_days=len(waste_days),
        state_machine_days=len(state_days),matched_machine_days=len(waste_days&state_days),
        quality_event_count=None,mtbf_status="failure_rule_not_configured",
        forecast_status="not_enabled_in_review_store",production_import=False)


def main(argv=None):
    parser=argparse.ArgumentParser(description="Offline native source review; no live ingestion or activation")
    parser.add_argument("--manifest",required=True,type=Path)
    parser.add_argument("--database",required=True,type=Path)
    args=parser.parse_args(argv)
    try:
        result=stage(args.manifest.resolve(),args.database)
    except (ReviewError,KeyError,TypeError,ValueError,IndexError,sqlite3.Error,OSError) as exc:
        print(json.dumps({"status":"blocked","code":str(exc) if isinstance(exc,ReviewError) else "invalid_review_input"}),file=sys.stderr)
        return 2
    print(json.dumps(result,indent=2,sort_keys=True))
    return 0


if __name__=="__main__":
    raise SystemExit(main())
