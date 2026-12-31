# ADR 0001 — synthetic-first foundation
Status: proposed for review.

Retain React/TypeScript + FastAPI + Python Functions + Azure SQL + Copilot Studio. Use SQLite only for local deterministic tests, SQLAlchemy Core and versioned Alembic migrations for portability. Azure SQL compatibility must be tested with the approved driver and tenant before live use. Use one Docker image serving compiled UI and API; a separate Functions runtime will handle ingestion later. No live integrations or real data at G0.

Mock mode is read-only and fails closed for any non-demo mode. All timestamps in synthetic fixtures are UTC. Counts are integers, rates decimal, interval boundaries half-open. Report grain is equipment + period + source revision; denominator is stored once per report. Source revisions retain lineage; correction and reconciliation behavior remains G1. No actual customer formulas or mappings assumed. Human review and privacy gate remain mandatory.
