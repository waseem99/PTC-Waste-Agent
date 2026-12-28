"""Offline RPA rehearsal. No network, secrets, live documents or external paths."""

import argparse
from dataclasses import dataclass
from datetime import timedelta
from hashlib import sha256
from io import BytesIO
import json
import os
import re
import time
from typing import Protocol
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from sqlalchemy import func
from backend.db import build_engine
from backend.ingestion import adapters, runtime
from backend.ingestion.fleet import PROFILES, START
from backend.ingestion.synthetic import json_bytes, waste_workbook
from backend.intelligence.common import RuleError, reflected, write_tx
from backend.intelligence.admin import published_mapping
from backend.intelligence.cases import audit

FORMATS = {"waste": "xlsx", "quality": "json", "states": "json"}
H = timedelta(hours=1)


@dataclass(frozen=True)
class Export:
    content: bytes
    checksum: str


class Driver(Protocol):
    def download(self, kind: str, hour: int) -> Export: ...


def fixture_book(rows):
    # Freeze ZIP and workbook creation times for identical retried fixture bytes.
    output = BytesIO()
    with (
        ZipFile(BytesIO(waste_workbook(rows))) as original,
        ZipFile(output, "w") as archive,
    ):
        for name in original.namelist():
            data = original.read(name)
            if name == "docProps/core.xml":
                data = re.sub(rb"\d{4}-\d\d-\d\dT[^<]+", b"2020-01-01T00:00:00Z", data)
            archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    return output.getvalue()


class Simulator:
    def __init__(self, story="recover"):
        if story not in {"recover", "persist"}:
            raise RuleError("invalid_story")
        self.story = story

    def equipment(self, kind, eq):
        return eq

    def download(self, kind, hour):
        rows = []
        start = START + hour * H
        for eq, profile in PROFILES.items():
            key = f"practice-{eq}-{hour}"
            n = (
                profile[2]
                if eq != "DEMO-03"
                else (2 if self.story == "recover" else 11)
            )
            scope = dict(
                id=key,
                equipment=self.equipment(kind, eq),
                start=start.isoformat(),
                end=(start + H).isoformat(),
            )
            if kind == "quality":
                for slot in range(4):
                    rows.append(
                        dict(
                            id=f"{key}-{slot}",
                            equipment=self.equipment(kind, eq),
                            timestamp=(start + slot * H / 4).isoformat(),
                            defect="D-A" if slot % 2 == 0 else "D-B",
                            quantity=n - 1 if slot % 2 == 0 else 1,
                        )
                    )
            elif kind == "waste":
                rows.append(
                    dict(
                        **scope,
                        production=profile[0],
                        waste=n,
                        tags={"D-A": n - 1, "D-B": 1},
                    )
                )
            elif kind == "states":
                rows.append(dict(**scope, state="RUN"))
            else:
                raise RuleError("unsupported_export")
        payload = fixture_book(rows) if kind == "waste" else json_bytes(rows)
        return Export(payload, sha256(payload).hexdigest())


def fetch(driver, kind, hour):
    for attempt in range(3):
        try:
            item = driver.download(kind, hour)
            break
        except (TimeoutError, ConnectionError):
            if attempt == 2:
                raise RuleError("download_unavailable") from None
        except FileNotFoundError:
            raise RuleError("export_missing") from None
    if (
        not isinstance(item, Export)
        or not isinstance(item.content, bytes)
        or not 0 < len(item.content) <= adapters.MAX_BYTES
        or sha256(item.content).hexdigest() != item.checksum
    ):
        raise RuleError("invalid_export")
    return item


def validate(kind, item, hour, mapping):
    start = START.replace(tzinfo=None) + hour * H
    try:
        rows = adapters.parse(kind, item.content, FORMATS[kind], mapping, [])
    except adapters.Invalid:
        raise RuleError("invalid_export") from None
    if kind == "quality":
        expected = {(eq, start + i * H / 4) for eq in PROFILES for i in range(4)}
        actual = {(r["equipment_code"], r["observed_at"]) for r in rows}
    else:
        expected = {(eq, start, start + H) for eq in PROFILES}
        actual = {(r["equipment_code"], r["starts_at"], r["ends_at"]) for r in rows}
    if expected != actual or len(rows) != len(expected):
        raise RuleError("incomplete_export")
    if kind == "waste" and any(
        not r["production"] or r["waste"] > r["production"] or not r["tags_available"]
        for r in rows
    ):
        raise RuleError("invalid_counts")
    return rows


def require_local(engine):
    if not (
        engine.dialect.name == "sqlite"
        and os.getenv("APP_MODE") == "synthetic"
        and os.getenv("AUTH_MODE", "demo") == "demo"
        and os.getenv("DEMO_WRITE_ENABLED") == "1"
        and os.getenv("DEMO_RETRIEVAL_ENABLED") == "1"
        and os.getenv("DEMO_HISTORY_ENABLED", "0") == "0"
        and not os.getenv("PARTIAL_SCOPE_REVIEW_CONFIG")
    ):
        raise RuleError("synthetic_retrieval_disabled")


def collect(engine, hour, driver: Driver | None = None):
    require_local(engine)
    if type(hour) is not int or not 16 <= hour < 40:
        raise RuleError("invalid_training_hour")
    driver = driver or Simulator()
    items = {k: fetch(driver, k, hour) for k in FORMATS}
    with write_tx(engine, purpose="ingestion") as conn:
        t = reflected(
            conn, "waste_reports", "source_heads", "source_versions", "audit_events"
        )
        w = t["waste_reports"]
        keys = {k: f"training-{hour}-{k}" for k in FORMATS}
        prior = {k: runtime.head_for(conn, t, k, key) for k, key in keys.items()}
        if any(prior.values()):
            if all(r and r["sha256"] == items[k].checksum for k, r in prior.items()):
                return dict(status="duplicate", hour=hour)
            raise RuleError("conflicting_export")
        ends = dict(
            conn.execute(
                runtime.active_facts(t, "waste")
                .with_only_columns(w.c.equipment_id, func.max(w.c.ends_at))
                .group_by(w.c.equipment_id)
            ).all()
        )
        if ends != {eq: START.replace(tzinfo=None) + hour * H for eq in PROFILES}:
            raise RuleError("unexpected_training_window")
        receipts = {}
        for kind, item in items.items():
            mapping = published_mapping(conn, kind)
            if isinstance(driver, Simulator):
                for eq in PROFILES:
                    alias = driver.equipment(kind, eq)
                    if alias != eq:
                        if mapping.equipment.get(alias, eq) != eq:
                            raise RuleError("mapping_conflict")
                        mapping.equipment[alias] = eq
            validate(kind, item, hour, mapping)
            result = runtime.attempt(
                conn,
                kind,
                keys[kind],
                "1",
                None,
                item.checksum,
                item.content,
                FORMATS[kind],
                mapping,
            )
            if result.status != "accepted":
                raise RuleError("rejected_export")
            receipts[kind] = dict(
                source=result.source_id, rows=result.record_count, sha256=item.checksum
            )
        audit(
            conn,
            t,
            None,
            "training-retriever",
            "synthetic_export_received",
            dict(hour=hour, files=receipts),
        )
        return dict(status="accepted", hour=hour, files=receipts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hour", type=int, default=16)
    parser.add_argument("--count", type=int, default=1)
    parser.add_argument("--seconds", type=int, default=3600)
    parser.add_argument("--story", choices=["recover", "persist"], default="recover")
    args = parser.parse_args()
    if (
        not 16 <= args.hour < args.hour + args.count <= 40
        or not 1 <= args.seconds <= 3600
    ):
        parser.error(
            "Use consecutive practice hours 16 through 39, separated by 1–3600 seconds."
        )
    engine = build_engine()
    try:
        for i in range(args.count):
            if i:
                time.sleep(args.seconds)
            print(
                json.dumps(collect(engine, args.hour + i, Simulator(args.story))),
                flush=True,
            )
    except RuleError as exc:
        raise SystemExit(str(exc)) from None
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
