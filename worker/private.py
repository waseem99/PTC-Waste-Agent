"""Private-development adapter for reviewed canonical inputs only.

The distributed review image is sealed. No real report mapping is implied.
"""
from pathlib import Path
import os

import httpx
from sqlalchemy import text
from backend.intelligence.common import digest
from backend.microsoft.deployment_check import permissions

from backend.microsoft import activation, orchestrator
from backend.microsoft.graph import managed_identity_token
from worker.runner import Deadline, execute, select_feed


def run(feed, now):
    if (feed not in ("waste","quality") or Path(__file__).with_name("REVIEW_ONLY").exists()
            or os.getenv("WORKER_FEED") != feed or os.getenv("CONNECTOR_MODE") != "private-dev"
            or os.getenv("PRIVATE_DEV_BACKFILL_ENABLED", "0") != "0"
            or os.getenv("WORKER_MAPPING") != "canonical-v1"
            or os.getenv("WORKER_APPROVED_MANIFEST") != os.getenv("PRIVATE_DEV_SOURCE_SHA256")):
        raise ValueError("activation_blocked")
    data, _, _, _, _ = activation.load("ingest")
    identity = data["sql"]["managed_identity_client_id"]
    if os.environ["AZURE_CLIENT_ID"] != identity:
        raise ValueError("identity_mismatch")
    manifests = orchestrator.private_manifests()
    orchestrator.silence_transport_logs()
    budget = Deadline()
    with httpx.Client(timeout=httpx.Timeout(20, connect=5), trust_env=False, follow_redirects=False) as client:
        # All jobs validate the same combined manifest before selecting any items.
        # Issue a token only on a selected Graph request after SQL preflight.
        sources = orchestrator.readers(client, None, manifests, wait=budget.wait)
        selected = select_feed(sources, feed)
        db = activation.engine("ingest")
        try:
            with db.connect() as conn:
                if not permissions(conn, "ingest", worker_feed=feed):
                    raise ValueError("sql_grants_blocked")
                codes = sorted(conn.execute(text("SELECT TOP (5) code FROM dbo.equipment")).scalars())
                if len(set(codes)) != 4 or digest(codes) != os.environ["WORKER_EQUIPMENT_SHA256"]:
                    raise ValueError("equipment_scope_mismatch")
            token = managed_identity_token(identity)
            for reader in selected:
                reader.token = token
            return execute(db, sources, feed, now, budget)
        finally:
            db.dispose()
