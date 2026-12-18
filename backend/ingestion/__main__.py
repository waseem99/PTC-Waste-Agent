"""Local synthetic ingestion CLI; no operational files."""
import argparse
from dataclasses import asdict
import json
from pathlib import Path
from backend.db import build_engine
from backend.ingestion.adapters import MAX_BYTES
from backend.ingestion.runtime import ingest

def main():
    parser = argparse.ArgumentParser(description="Ingest invented fixture data only")
    parser.add_argument("kind", choices=["quality", "waste", "states"])
    parser.add_argument("file", type=Path)
    parser.add_argument("--key", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--previous")
    parser.add_argument("--format", choices=["json", "xlsx"], required=True)
    args = parser.parse_args()
    if args.file.stat().st_size > MAX_BYTES:
        parser.error("File exceeds size limit")
    engine = build_engine()
    try:
        result = ingest(engine, kind=args.kind, external_key=args.key, revision=args.revision,
                        expected_previous=args.previous, payload=args.file.read_bytes(), fmt=args.format)
        print(json.dumps(asdict(result), indent=2))
        return 2 if result.status == "rejected" else 0
    finally:
        engine.dispose()

if __name__ == "__main__":
    raise SystemExit(main())
