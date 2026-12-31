# Synthetic application (WA-018, WA-020, WA-022)

This page describes the dashboard profile. For operator startup and synthetic test profiles see [local development](local-development.md).

Read-only API contracts: /workspace, /equipment, /kpis, /trends, /pareto, /data-status, /evaluations, /cases and /cases/{id}. Explicit UTC reporting windows and equipment filters; paginated evaluations and case lists. Rates are serialized as decimal strings; unknowns remain null; tag counts do not represent unique rejected units. Source lineage and ingestion time are not live freshness. Recorded evaluations are historical, not current alarms.

Run Docker Compose locally (loopback binding) or migrate/seed, then DEMO_WRITE_ENABLED=1 uvicorn backend.main:app --host 127.0.0.1 --port 8000 with a local frontend. The container by default is read-only unless the explicit environment flag is set. Local write routes /demo/scan, /demo/cases and /demo/cases/{id}/commands require a local Origin and custom header. Fixed demo personas are NOT authentication; do not expose the demo publicly or use real data. Real authentication and authorization integration WA-032; verified action evidence WA-019/030. No tenant access or machine control.

Historical demo scan creates an invented 3% overall threshold if absent, evaluates active report windows using their last end time and a 24-hour max age. This is an explicit demo trigger, not a live scheduler. Case actions use service validation, optimistic concurrency and idempotency. Reviewer must be independent; evidence reference is a synthetic attestation only. Simulated guide is static, not Copilot (WA-024/025). UI allows refresh, manual creation, case resume, status filtering, and report lineage.

For synthetic QA, `GET /api/v1/workspace` reports the server switch in
`write_enabled` and the permitted demo browser addresses in `demo_write_origins`.
The UI requires both the switch and an exact match with the current browser
origin. A missing list keeps the synthetic UI read-only. The API independently
enforces the command header and origin on every write. Authenticated workspaces
retain their existing authorization path.

For deployed QA, use the handbook's approved local tunnel on port 8000.
Confirm the expected machine names and rates before any writes. On an isolated
test instance, run the demo breach scan twice on machine 1 and verify six
breaches and no duplicate cases. Record the resulting case count and verify
one assignment persists after reload. A working overview alone does not
verify commands. Leave any proxy Origin header unchanged.

Browser tests run against the container, with desktop and mobile screenshots uploaded as CI artifacts. No production deployment.

P1: if a newer import was rejected, the last accepted counts/raw reported values and source IDs are retained for audit, but aggregate waste rate, Pareto and computed rates from the rejected logical source are unavailable (`null`) with warning `latest_source_rejected`. A newly accepted revision restores calculation. Do not derive a replacement current KPI from retained counts.
