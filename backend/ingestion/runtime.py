"""Transactional synthetic ingestion; immutable revisions and current source pointers."""
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import logging
import time
from uuid import uuid4
from sqlalchemy import select, and_, func
from backend.intelligence.common import guard_write, begin_write, reflected
from sqlalchemy.exc import IntegrityError, OperationalError
from backend.ingestion.adapters import Diagnostic, Invalid, label, parse, MAX_COUNT

LOG = logging.getLogger(__name__)
PARSER_VERSION = "synthetic-3"
FACTS = {"quality": "quality_observations", "waste": "waste_reports", "states": "machine_intervals"}

def uid():
    return uuid4().hex

def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)

@dataclass(frozen=True)
class Result:
    run_id: str
    status: str
    source_id: str | None
    record_count: int
    diagnostics: tuple[Diagnostic, ...]

def tables(conn):
    names = ("equipment", "defects", "ingestion_runs", "source_versions", "source_heads", "ingestion_attempts",
             "ingestion_diagnostics", "quality_observations", "waste_reports", "waste_tags", "waste_tag_channels", "machine_intervals")
    return reflected(conn,*names)

def active_facts(t, kind):
    fact, heads = t[FACTS[kind]], t["source_heads"]
    return select(fact).join(heads, and_(fact.c.source_id == heads.c.source_id, heads.c.source_kind == kind))

def active_count(conn, kind):
    return conn.execute(select(func.count()).select_from(active_facts(tables(conn), kind).subquery())).scalar_one()

def source_is_rejected(conn, source_id, *, tables=None):
    t = tables if tables is not None else reflected(conn,"source_versions","ingestion_attempts","ingestion_runs")
    v,a,r = t["source_versions"],t["ingestion_attempts"],t["ingestion_runs"]
    source = conn.execute(select(v).where(v.c.id == source_id)).mappings().one()
    latest = conn.execute(select(r.c.status).join(a,a.c.run_id == r.c.id).where(
        r.c.source_kind == source["source_kind"],a.c.external_key == source["external_key"],
        r.c.status.in_(["accepted","rejected"])).order_by(r.c.started_at.desc(),r.c.id.desc()).limit(1)).scalar()
    return latest == "rejected"

def head_for(conn, t, kind, key):
    h, v = t["source_heads"], t["source_versions"]
    return conn.execute(select(v).join(h, h.c.source_id == v.c.id).where(h.c.source_kind == kind, h.c.external_key == key)).mappings().first()

def prepare(conn, t, kind, key, rows):
    eq = dict(conn.execute(select(t["equipment"].c.code, t["equipment"].c.id)).all())
    defects = dict(conn.execute(select(t["defects"].c.code, t["defects"].c.id)).all())
    for row in rows:
        loc = row["location"]
        if row["equipment_code"] not in eq:
            raise Invalid("unmapped_equipment", loc)
        row["equipment_id"] = eq[row["equipment_code"]]
        if kind == "quality":
            if row["defect_code"] not in defects:
                raise Invalid("unmapped_defect", loc)
            row["defect_id"] = defects[row["defect_code"]]
        if kind == "waste":
            totals = {}
            for tag in row["tags"]:
                if tag["defect_code"] not in defects:
                    raise Invalid("unmapped_defect", tag["location"])
                tag["defect_id"] = defects[tag["defect_code"]]
                totals[tag["defect_id"]] = totals.get(tag["defect_id"], 0) + tag["quantity"]
                if totals[tag["defect_id"]] > MAX_COUNT:
                    raise Invalid("tag_total_overflow", tag["location"])
    # Other logical sources must not contribute the same observation or overlapping periods.
    h = t["source_heads"]
    fact = t[FACTS[kind]]
    other = active_facts(t, kind).where(h.c.external_key != key)
    for row in rows:
        if kind == "quality":
            query = other.where(fact.c.external_key == row["external_key"])
        else:
            query = other.where(fact.c.equipment_id == row["equipment_id"],
                fact.c.starts_at < row["ends_at"], fact.c.ends_at > row["starts_at"])
        if conn.execute(query.limit(1)).first():
            raise Invalid("cross_source_duplicate" if kind == "quality" else "cross_source_overlap", row["location"])

def write_facts(conn, t, kind, source, rows):
    for row in rows:
        pk = uid()
        common = dict(id=pk, source_id=source, equipment_id=row["equipment_id"], external_key=row["external_key"])
        if kind == "quality":
            conn.execute(t["quality_observations"].insert().values(**common, defect_id=row["defect_id"],
                observed_at=row["observed_at"], quantity=row["quantity"], product_code=row["product_code"]))
        else:
            common.update(starts_at=row["starts_at"], ends_at=row["ends_at"])
            if kind == "states":
                conn.execute(t["machine_intervals"].insert().values(**common, state=row["state"], source_state=row["source_state"],
                    reported_duration_seconds=row["reported_duration_seconds"]))
            else:
                conn.execute(t["waste_reports"].insert().values(**common, production=row["production"],
                    waste=row["waste"], reported_rate=row["reported_rate"], tags_available=row["tags_available"]))
                grouped = {}
                for tag in row["tags"]:
                    grouped.setdefault(tag["defect_id"], []).append(tag)
                for defect, group in grouped.items():
                    tag_id = uid()
                    conn.execute(t["waste_tags"].insert().values(id=tag_id, report_id=pk, defect_id=defect, quantity=sum(x["quantity"] for x in group)))
                    for tag in group:
                        conn.execute(t["waste_tag_channels"].insert().values(id=uid(), tag_id=tag_id, channel=tag["channel"], quantity=tag["quantity"]))

def attempt(conn, kind, key, revision, expected_previous, digest, payload, fmt, mapping):
    t = tables(conn)
    run_id, start = uid(), now()
    conn.execute(t["ingestion_runs"].insert().values(id=run_id, source_kind=kind, status="running", parser_version=PARSER_VERSION, started_at=start))
    v, h = t["source_versions"], t["source_heads"]
    prior = conn.execute(select(v).where(v.c.source_kind == kind, v.c.external_key == key, v.c.revision == revision)).mappings().first()
    current = head_for(conn, t, kind, key)
    source_id, record_count = None, 0
    diagnostics = []
    status = "rejected"
    if prior:
        source_id = prior["id"]
        if prior["sha256"] != digest:
            diagnostics.append(Diagnostic("error", "revision_content_conflict", "document"))
        elif prior["validation_status"] == "valid":
            status = "duplicate"
        else:
            diagnostics.append(Diagnostic("error", "previously_rejected_revision", "document"))
    elif (current["revision"] if current else None) != expected_previous:
        diagnostics.append(Diagnostic("error", "stale_predecessor", "document"))
    else:
        source_id = uid()
        try:
            with conn.begin_nested():
                rows = parse(kind, payload, fmt, mapping, diagnostics)
                prepare(conn, t, kind, key, rows)
                conn.execute(v.insert().values(id=source_id, run_id=run_id, source_kind=kind, external_key=key,
                    revision=revision, sha256=digest, validation_status="valid"))
                write_facts(conn, t, kind, source_id, rows)
                if current:
                    conn.execute(h.update().where(h.c.source_kind == kind, h.c.external_key == key).values(source_id=source_id))
                else:
                    conn.execute(h.insert().values(source_kind=kind, external_key=key, source_id=source_id))
            record_count, status = len(rows), "accepted"
        except Invalid as exc:
            diagnostics.append(exc.diagnostic)
        except IntegrityError:
            diagnostics.append(Diagnostic("error", "integrity_constraint", "document"))
        if status == "rejected":
            conn.execute(v.insert().values(id=source_id, run_id=run_id, source_kind=kind, external_key=key,
                revision=revision, sha256=digest, validation_status="rejected"))
    conn.execute(t["ingestion_attempts"].insert().values(run_id=run_id, external_key=key, revision=revision,
        sha256=digest, source_id=source_id, record_count=record_count))
    for d in diagnostics:
        conn.execute(t["ingestion_diagnostics"].insert().values(id=uid(), run_id=run_id, severity=d.severity, code=d.code, location=d.location))
    conn.execute(t["ingestion_runs"].update().where(t["ingestion_runs"].c.id == run_id).values(status=status, finished_at=now()))
    return Result(run_id, status, source_id, record_count, tuple(diagnostics))

def ingest(engine, *, kind, external_key, revision, payload, fmt, expected_previous=None, mapping=None, retries=3):
    guard_write(engine,"ingestion")
    if kind not in FACTS:
        raise Invalid("unsupported_source")
    key, rev = label(external_key, "source", 256), label(revision, "source")
    if expected_previous is not None:
        expected_previous = label(expected_previous, "source")
    if not isinstance(payload, bytes):
        raise Invalid("invalid_payload_type")
    digest = hashlib.sha256(payload).hexdigest()
    if not 1 <= retries <= 5:
        raise ValueError("retries must be 1–5")
    for i in range(retries):
        try:
            with engine.connect() as conn:
                begin_write(conn)
                try:
                    from backend.intelligence.admin import published_mapping
                    result = attempt(conn, kind, key, rev, expected_previous, digest, payload, fmt, mapping if mapping is not None else published_mapping(conn, kind))
                    conn.commit()
                except BaseException:
                    conn.rollback()
                    raise
            LOG.info("ingestion status=%s run=%s records=%s", result.status, result.run_id, result.record_count)
            return result
        except OperationalError as exc:
            if "locked" not in str(exc.orig).lower() or i == retries - 1:
                raise
            time.sleep(0.05 * (2 ** i))
    raise AssertionError("unreachable")
