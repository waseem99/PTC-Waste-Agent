"""Single invocation. JSON output is limited to fixed codes and aggregate values."""
import argparse
from datetime import datetime, timezone
import json
import logging
import os
import resource
import time

from worker.runner import FEEDS, execute, validate


class Arguments(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError("invalid_arguments")


def main(argv=None):
    started = time.monotonic()
    logging.disable(logging.CRITICAL)
    result = dict(event="report_worker", status="failed", production_authorized=False)
    try:
        parser = Arguments(add_help=False, allow_abbrev=False)
        parser.add_argument("--feed", choices=FEEDS, required=True)
        parser.add_argument("--mode", choices=("validate", "synthetic", "private-dev"), required=True)
        args = parser.parse_args(argv)
        result.update(feed=args.feed, mode=args.mode)
        now = datetime.now(timezone.utc)
        if args.mode == "private-dev":
            from worker.private import run
            report = run(args.feed, now)
        else:
            if (os.getenv("APP_MODE") != "synthetic" or "DATABASE_URL" in os.environ
                    or os.getenv("CONNECTOR_MODE", "disabled") != "disabled"
                    or any(k.startswith("PRIVATE_DEV_") for k in os.environ)):
                raise ValueError("invalid_mode")
            from worker.synthetic import fixtures, sandbox
            readers = fixtures(now)
            if args.mode == "validate":
                report = validate(readers, args.feed)
            else:
                with sandbox() as engine:
                    report = execute(engine, readers, args.feed, now)
        result.update(report)
    except Exception:
        result["status"] = "failed"
    result["duration_ms"] = round((time.monotonic() - started) * 1000)
    result["peak_rss_kib"] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    print(json.dumps(result, sort_keys=True))
    return 0 if result["status"] in {"success", "not_due", "busy"} else 1


if __name__ == "__main__":
    raise SystemExit(main())
