"""Atomic, versioned native review -> operational evidence bridge.

Never import to the legacy synthetic metric tables. Private dev uses the existing
ingest identity and schema gate. An offline replica can be exercised without Azure.
"""
from collections import defaultdict, Counter
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256
import argparse
import json
import os
from pathlib import Path
import re
import sqlite3

from sqlalchemy import select, func
from backend.intelligence.common import write_tx, reflected, timestamp, utc, RuleError
from backend.ingestion.native_review import REVIEW_DATABASE_ID, RATE_VERSION, MAX_COUNT, digest, as_percent, fraction

TABLES=("native_source_versions","native_source_heads","native_waste_reports","native_waste_tags",
        "native_machine_intervals","native_defect_catalogue")
COLLECTIONS={"waste":("waste_reports","waste_tags"),"states":("machine_intervals",),"catalogue":("defect_catalogue",)}
MAX_REVIEW_BYTES=512*1024*1024
MAX_FACTS=500_000
HEX=re.compile(r"^[0-9a-f]{64}$")


def check(value,code):
    if not value:
        raise RuleError(code)


def hash_file(path):
    check(path.is_file() and 0<path.stat().st_size<=MAX_REVIEW_BYTES,"review_file_limit")
    h=sha256()
    with path.open("rb") as f:
        for c in iter(lambda:f.read(1024*1024),b""):
            h.update(c)
    return h.hexdigest()


def n(value):
    check(type(value) is int and 0<=value<=MAX_COUNT,"invalid_native_count")
    return value


def txt(value,limit=255):
    check(isinstance(value,str) and 0<len(value)<=limit,"invalid_native_text")
    return value


def dt(value):
    check(isinstance(value,str),"invalid_native_time")
    try:
        return utc(datetime.fromisoformat(value))
    except (ValueError,TypeError):
        raise RuleError("invalid_native_time") from None


def day(value):
    try:
        check(datetime.strptime(value,"%Y-%m-%d").date().isoformat()==value,"invalid_native_day")
        return value
    except (ValueError,TypeError):
        raise RuleError("invalid_native_day") from None


def rate(numerator,denominator,good):
    return as_percent(fraction(numerator,denominator)) if good else None


def at(value):
    return value.replace(tzinfo=timezone.utc).isoformat()


def dec(value):
    return None if value is None else Decimal(value)


def review_snapshot(path,expected_sha):
    """Read only a bounded, checksum-pinned, local native review store."""
    check(isinstance(expected_sha,str) and HEX.fullmatch(expected_sha),"invalid_review_sha")
    check(hash_file(path)==expected_sha,"review_checksum_mismatch")
    # A live WAL would make a file hash insufficient to identify the snapshot.
    check(not Path(str(path)+"-wal").exists() and not Path(str(path)+"-journal").exists(),"review_snapshot_not_closed")
    try:
        with sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True) as conn:
            conn.row_factory=sqlite3.Row
            conn.execute("PRAGMA query_only=ON")
            conn.execute("BEGIN")
            check(conn.execute("PRAGMA application_id").fetchone()[0]==REVIEW_DATABASE_ID,"not_review_database")
            check(conn.execute("PRAGMA quick_check").fetchone()[0]=="ok" and
                  not conn.execute("PRAGMA foreign_key_check").fetchone(),"review_integrity_failure")
            count=conn.execute("SELECT COUNT(*) FROM current_facts").fetchone()[0]
            check(0<count<=MAX_FACTS,"review_record_limit")
            sources={}
            for row in conn.execute("SELECT v.* FROM source_versions v JOIN source_heads h USING(source_key,revision)"):
                row=dict(row)
                key=txt(row["source_key"],256)
                check(row["kind"] in COLLECTIONS and all(HEX.fullmatch(row[k]) for k in
                      ("revision","payload_sha","manifest_sha")),"invalid_review_revision")
                check(row["revision"]==digest([row["payload_sha"],row["manifest_sha"]]),"invalid_review_revision")
                sources[key]=dict(row,records=defaultdict(list))
            check(0<len(sources)<=2000,"review_source_limit")
            for row in conn.execute("SELECT source_key,revision,collection,record_id,body FROM current_facts"):
                source=sources[row["source_key"]]
                check(source["revision"]==row["revision"] and row["collection"] in COLLECTIONS[source["kind"]],"invalid_review_collection")
                body=json.loads(row["body"])
                check(body["id"]==row["record_id"] and HEX.fullmatch(body["id"]),"invalid_review_record")
                source["records"][row["collection"]].append(body)
            check(all(s["records"] for s in sources.values()),"empty_review_source")
    except RuleError:
        raise
    except (sqlite3.Error,ValueError,KeyError,TypeError,AttributeError):
        raise RuleError("invalid_review_snapshot") from None
    check(hash_file(path)==expected_sha,"review_checksum_mismatch")
    return sources


def active(table,tables):
    return table.join(tables["native_source_heads"],table.c.source_id==tables["native_source_heads"].c.source_id)


def source_payload(row):
    # No raw records in model context or stdout; retained only in the restricted database.
    return json.dumps(row,ensure_ascii=True,sort_keys=True,separators=(",",":"))


def prepare(source,aliases,units):
    """Revalidate typed fields and deterministic counts before any operational write."""
    result=defaultdict(list)
    key=source["source_key"]
    records=source["records"]
    staged_equipment={r["equipment"] for collection in ("waste_reports","machine_intervals") for r in records.get(collection,[])}
    relevant={e:aliases[e] for e in sorted(staged_equipment)}
    unit_map={e:units.get(e) for e in sorted(staged_equipment)}
    md=digest([relevant,unit_map])
    sid=digest([digest(key),source["revision"],md])
    rows=records.get("waste_reports",[])
    report_lookup={}
    for r in rows:
        good,whole,partial=(n(r[k]) for k in ("production","waste","partial_waste"))
        check(good or not (whole or partial),"invalid_native_denominator")
        wd,pd=n(good+whole),n(good+partial)
        check((wd,pd)==(r["waste_denominator"],r["partial_denominator"]) and r["definition"]==RATE_VERSION,
              "invalid_native_definition")
        wr,pr=rate(whole,wd,good),rate(partial,pd,good)
        check((wr,pr)==(r["waste_percent"],r["partial_percent"]),"invalid_native_rate")
        for computed,reported in ((wr,r["reported_waste_percent"]),(pr,r["reported_partial_percent"])):
            check((reported is None and computed is None) or
                  (computed is not None and reported is not None and abs(Decimal(reported)-Decimal(computed))<=Decimal("0.000001")),
                  "invalid_native_reported_rate")
        a,b=dt(r["start"]),dt(r["end"])
        check(a<b,"invalid_native_time")
        rid=digest([sid,r["id"]])
        report_lookup[r["id"]]=(rid,partial,pd,good)
        unit=unit_map[r["equipment"]] or r["unit"]
        if r["unit"] is not None and unit_map[r["equipment"]] is not None:
            check(r["unit"]==unit,"native_unit_conflict")
        if unit is not None:
            txt(unit,128)
        result["native_waste_reports"].append(dict(id=rid,source_id=sid,record_key=r["id"],
            equipment_id=relevant[r["equipment"]],production_day=day(r["source_day"]),
            starts_at=a,ends_at=b,good_production=good,whole_waste=whole,partial_waste=partial,
            whole_denominator=wd,partial_denominator=pd,whole_rate=dec(wr),partial_rate=dec(pr),
            reported_whole_rate=dec(r["reported_waste_percent"]),reported_partial_rate=dec(r["reported_partial_percent"]),
            unit=unit,definition_version=RATE_VERSION,provenance=source_payload(r)))
    totals=Counter()
    for r in records.get("waste_tags",[]):
        check(r["report_id"] in report_lookup,"orphan_native_tag")
        rid,partial,pd,good=report_lookup[r["report_id"]]
        qty=n(r["quantity"])
        totals[r["report_id"]]+=qty
        value=rate(qty,pd,good)
        check(value==r["rate_percent"],"invalid_native_tag_rate")
        result["native_waste_tags"].append(dict(id=digest([sid,r["id"]]),source_id=sid,record_key=r["id"],
            report_id=rid,module=txt(r["module"],128),label=txt(r["tag"]),quantity=qty,rate=dec(value),provenance=source_payload(r)))
    check(all(totals[key]==v[1] for key,v in report_lookup.items()),"native_tag_total_mismatch")
    for r in records.get("machine_intervals",[]):
        a,b=dt(r["start"]),dt(r["end"])
        wa,wb=dt(r["window_start"]),dt(r["window_end"])
        seconds=n(r["duration_seconds"])
        check(wa<=a<b<=wb and (b-a).total_seconds()==seconds,"invalid_native_interval")
        slices=r["shift_slices"]
        check(isinstance(slices,dict) and slices and all(k.isdigit() and int(k)>0 and n(v)>0 for k,v in slices.items())
              and sum(slices.values())==seconds,"invalid_native_shift")
        check(type(r["process_failure_flag"]) is bool and type(r["shift"]) is int and r["shift"]>0
              and str(r["shift"]) in slices,"invalid_native_flag")
        check(r["classification"] in {"RUN","PLANNED","UNPLANNED","UNKNOWN"},"invalid_native_state")
        result["native_machine_intervals"].append(dict(id=digest([sid,r["id"]]),source_id=sid,record_key=r["id"],
            equipment_id=relevant[r["equipment"]],production_day=day(r["source_day"]),starts_at=a,ends_at=b,
            window_start=wa,window_end=wb,duration_seconds=seconds,classification=r["classification"],
            source_category=txt(r["category"],128),process_failure_flag=r["process_failure_flag"],
            start_shift=r["shift"],shift_slices=source_payload(slices),provenance=source_payload(r)))
    external_ids=set()
    for r in records.get("defect_catalogue",[]):
        ext=txt(r["external_id"],128)
        check(ext not in external_ids,"duplicate_native_catalogue_id")
        external_ids.add(ext)
        result["native_defect_catalogue"].append(dict(id=digest([sid,r["id"]]),source_id=sid,record_key=r["id"],
            external_id=ext,title=txt(r["title"]),fault=txt(r["fault"]),material=txt(r["material"]),
            category=txt(r["category"]),created_at=dt(r["created_at"]),provenance=source_payload(r)))
    check(sum(map(len,result.values()))==sum(map(len,records.values())),"native_record_mismatch")
    check(sum(map(len,result.values()))>0,"empty_native_source")
    version=dict(id=sid,source_key=digest(key),stage_revision=source["revision"],
        payload_sha256=source["payload_sha"],layout_sha256=source["manifest_sha"],mapping_sha256=md,
        kind=source["kind"],imported_at=timestamp(),record_count=sum(map(len,result.values())))
    return version,result


def check_active(conn,t):
    """Aliases must be one-to-one and active periods must not overlap across sources."""
    for name in ("native_waste_reports","native_machine_intervals"):
        table=t[name]
        q=select(table.c.equipment_id,table.c.starts_at,table.c.ends_at).select_from(active(table,t)).order_by(
            table.c.equipment_id,table.c.starts_at,table.c.ends_at)
        previous={}
        for eq,a,b in conn.execute(q):
            check(eq not in previous or a>=previous[eq],"native_cross_source_overlap")
            previous[eq]=b


def scoped_sources(sources, aliases):
    """Filter a verified snapshot by an explicit subset; never copy out-of-scope facts."""
    selected={}
    for key,source in sources.items():
        if source["kind"] not in {"waste","states"}:
            continue
        original=source["records"]
        reports=[r for r in original.get("waste_reports",[]) if r["equipment"] in aliases]
        ids={r["id"] for r in reports}
        tags=[r for r in original.get("waste_tags",[]) if r["report_id"] in ids]
        states=[r for r in original.get("machine_intervals",[]) if r["equipment"] in aliases]
        records={k:v for k,v in (("waste_reports",reports),("waste_tags",tags),("machine_intervals",states)) if v}
        if records:
            selected[key]=dict(source,records=records)
    return selected


def import_review(engine,path,expected_sha,aliases,*,units=None,expected_heads=None,offline_partial_scope=False,partial_scope_mode="demo"):
    """Import active staged sources as immutable versions in one serialized transaction."""
    units={} if units is None else units
    expected_heads={} if expected_heads is None else expected_heads
    check(isinstance(aliases,dict) and isinstance(units,dict) and isinstance(expected_heads,dict),"invalid_native_mapping")
    check(all(isinstance(k,str) and isinstance(v,str) and 0<len(v)<=64 for k,v in aliases.items()),"invalid_native_mapping")
    check(len(set(aliases.values()))==len(aliases),"native_alias_collision")
    check(set(units)<=set(aliases) and all(v is None or isinstance(v,str) and 0<len(v)<=128 for v in units.values()),"invalid_native_units")
    sources=review_snapshot(path,expected_sha)
    if offline_partial_scope:
        # A fresh, explicitly isolated review replica only. No private-dev or production writes.
        check(os.getenv("APP_MODE","synthetic")=="synthetic" and engine.dialect.name=="sqlite","offline_scope_required")
        from backend.ingestion.partial_scope import PartialScope
        PartialScope(frozenset(aliases.values()),scope_mode=partial_scope_mode)
        sources=scoped_sources(sources,aliases)
    check(set(expected_heads)<=set(sources) and all(isinstance(v,str) and HEX.fullmatch(v) for v in expected_heads.values()),"invalid_native_predecessor")
    observed={r["equipment"] for s in sources.values() for c in ("waste_reports","machine_intervals") for r in s["records"].get(c,[])}
    check(set(aliases)==observed,"native_equipment_mapping_incomplete")
    stats=Counter()
    with write_tx(engine,purpose="ingestion") as conn:
        t=reflected(conn,*TABLES,"equipment")
        master=t["equipment"]
        known=set(conn.execute(select(master.c.id)).scalars())
        if offline_partial_scope:
            check(known==set(aliases.values()),"scoped_replica_master_mismatch")
            for name in ("native_waste_reports","native_machine_intervals"):
                check(set(conn.execute(select(t[name].c.equipment_id).distinct()).scalars())<=known,"scoped_replica_contains_other_equipment")
            check(not conn.execute(select(t["native_defect_catalogue"].c.id).limit(1)).first(),"scoped_replica_contains_legacy_catalogue")
        check(set(aliases.values())<=known,"native_equipment_master_missing")
        versions,heads=t["native_source_versions"],t["native_source_heads"]
        for key,source in sorted(sources.items()):
            version,records=prepare(source,aliases,units)
            sid=version["id"]
            if conn.execute(select(versions.c.id).where(versions.c.id==sid)).first():
                stats["replayed"]+=1
                continue
            current=conn.execute(select(heads.c.source_id).where(heads.c.id==version["source_key"])).scalar()
            check(current==expected_heads.get(key),"native_stale_predecessor")
            if current is not None:
                check(conn.execute(select(versions.c.kind).where(versions.c.id==current)).scalar_one()==version["kind"],"native_source_kind_conflict")
            conn.execute(versions.insert().values(**version))
            for name in TABLES[2:]:
                rows=records.get(name,[])
                for i in range(0,len(rows),100):
                    conn.execute(t[name].insert(),rows[i:i+100])
            if current is None:
                conn.execute(heads.insert().values(id=version["source_key"],source_id=sid))
            else:
                conn.execute(heads.update().where(heads.c.id==version["source_key"]).values(source_id=sid))
            stats["accepted"]+=1
        check_active(conn,t)
        counts={name:conn.execute(select(func.count()).select_from(active(t[name],t))).scalar_one() for name in TABLES[2:]}
    return dict(status="reconciled",records=counts,run=dict(stats),production_import=False)


def main():
    parser=argparse.ArgumentParser(description="Authorized private-dev native evidence import only")
    parser.add_argument("--staging",required=True,type=Path)
    parser.add_argument("--config",required=True,type=Path)
    args=parser.parse_args()
    engine=None
    try:
        # No synthetic/demo data path or public CLI mode. Offline review replicas
        # use the library function with a locally created disposable SQL engine.
        if os.getenv("APP_MODE")!="private-dev" or os.getenv("PRIVATE_DEV_ROLE")!="ingest":
            raise RuleError("private_ingest_identity_required")
        staging,cfg=args.staging.resolve(),args.config.resolve()
        check(not staging.is_relative_to(Path.cwd().resolve()) and not cfg.is_relative_to(Path.cwd().resolve()),"private_external_paths_required")
        check(cfg.stat().st_size<=1_000_000,"invalid_native_mapping")
        c=json.loads(cfg.read_text())
        check(set(c)=={"sha256","equipment_aliases","approved_units","expected_heads"},"invalid_native_mapping")
        from backend.db import build_engine
        engine=build_engine()
        result=import_review(engine,staging,c["sha256"],c["equipment_aliases"],units=c["approved_units"],expected_heads=c["expected_heads"])
        print(json.dumps(result,sort_keys=True))
    except Exception:
        # Private error details never escape to terminal/CI telemetry.
        print('{"status":"blocked"}')
        return 2
    finally:
        if engine is not None:
            engine.dispose()
    return 0


if __name__=="__main__":
    raise SystemExit(main())
