"""Offline mock Graph polling and checkpoint status."""
import argparse
import json
from backend.db import build_engine
from backend.integrations.mock import mock_backfill
from backend.integrations.poll import health

def main():
    p=argparse.ArgumentParser()
    p.add_argument("operation",choices=["backfill","health"])
    args=p.parse_args()
    engine=build_engine()
    try:
        result=mock_backfill(engine) if args.operation=="backfill" else health(engine)
        print(json.dumps(result,default=str,indent=2))
        return 1 if any(x["status"] not in {"success"} for x in result) else 0
    finally:
        engine.dispose()

if __name__=="__main__":
    raise SystemExit(main())
