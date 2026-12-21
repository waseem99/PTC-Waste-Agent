# Production integration preparation — review only

> Current candidate: [managed Functions review only](../release/managed-review-handoff.md). Custom Functions is held. Do not provision, deploy, enable polling, or import actual records from this runbook.

This is the next implementation slice on PR #54. No tenant request, Azure connection, provisioning, permissions change, or client-data import was made. The actual application still refuses non-synthetic APP_MODE; do not turn off that guard. The SQL probe is separate from the application, read-only, and not evidence of live runtime support. Repository remains public until owner changes it.

## 1. Private preparation
Obtain written IT authorization, make repository private, protect main and approve the canonical PR chain. Use an isolated private development environment, separate from production, with named owners, approved region/SKUs, private network endpoints/DNS, controlled egress, and least-privilege managed identities. See [PTC IT request](ptc-it-request.md). Do not copy any client identifiers or secrets into the example files, CI logs, GitHub, or chat.

## 2. SQL connectivity and migrations (WA-031)
The existing SQL Server compatibility suite exercises disposable SQL Server migrations, UTC normalization and transaction-serialized writes. Current runtime guard still disallows Azure SQL. Prepare review scripts offline:
```sh
sh infra/migration-plan.sh /tmp/waste-migrations
```
Scripts contain full initial DDL, 0006→0008 and 0007→0008 upgrade SQL, not a deployment instruction. Review schema, Unicode/collation, timezone, constraints, indexes, transaction locks, deadlock/retry behavior, separate migration/runtime roles and backup/restore. Actual schema and migration path must be verified; never run initial DDL on an existing database. No live migration executor is provided.

Copy infra/private-dev.example.json to an approved private location; fill the approved dev SQL endpoint, database, managed identity client ID, Entra app IDs, host and change reference. From the authorized App Service/managed-identity environment with ODBC Driver 18 and requirements-sql.txt installed, validate config offline first:
```sh
python -m backend.microsoft.preflight validate --config /private/approved.json
```
Only with explicit authorization, run the separate read-only probe:
```sh
python -m backend.microsoft.preflight sql-probe --config /private/approved.json --authorized-private-dev
```
It checks Azure SQL engine edition, the tested binary UTF-8 collation and one current Alembic revision (0008), returns redacted readiness flags and never runs DDL or enables the application. An empty or old schema is blocked pending DBA review. Entra managed identity with strict TLS and certificate verification; no SQL password or trust-server-certificate override. It is not permitted in CI. Actual network and managed identity grants must be verified by IT. The tested collation is a provisional compatibility requirement, not an approved PTC standard.

Reference: Microsoft ODBC Entra authentication https://learn.microsoft.com/en-us/sql/connect/odbc/using-azure-active-directory .

## 3. SharePoint data (WA-011/016)
Approved private file/List manifests use the strict source_config reader factory with injected HTTP client and token provider. File path uses existing read-only drive delta and approved item IDs/download hosts; waste reports stay XLSX. List path supports quality and machine-state rows only, not waste List joins. Map actual internal scalar field names to canonical columns, require offset-bearing timestamps, count integers, exact site/List IDs, fixed UTC reporting window and explicit approved item IDs. Do not infer missing fields or records; complex lookup/person fields need a reviewed adapter. See synthetic file-manifest.example.json and list-manifest.example.json. Graph list reader uses paged GET /sites/{site-id}/lists/{list-id}/items with expanded selected fields; bounded full scans (default 100 pages / 2,000 total rows), compares two snapshots with eTags/content, rejects changes, missing/deleted expected rows, duplicate IDs, cross-scope links and oversized payload. It does not implement List delta or guarantee transactional consistency across scans. Bounded snapshot scope requires approved partitioning/manifest strategy for larger lists. Canonical bytes and revision hash feed normal adapters, reporting window validation and immutable source heads. Replay does not inflate active facts. Expected IDs must be deliberately revised after review; no automatic deletion. Actual historical coverage and List/file schemas are still unverified. No live runner is exposed; integrate and test privately with managed identity and approved source scope after IT authorization.

Reference: Graph list items API https://learn.microsoft.com/en-us/graph/api/listitem-list?view=graph-rest-1.0 .

## 4. Entra and Copilot Studio (WA-025/032)
Prepare tenant-specific connector copy offline:
```sh
python -m backend.microsoft.preflight connector --config /private/approved.json --output /private/connector.json
```
Output outside working tree, no secret, no connector registration. Configure distinct API, SPA and connector registrations; API v2 access tokens, delegated Waste.Access scope, roles Waste.Manager/Operator/Reviewer, per-user equipment grants. Approved SPA and connector application IDs populate ENTRA_ALLOWED_CLIENT_IDS. Use verified mode only in authorized private synthetic testing; no demo fallback. Review tenant-specific redirect URIs, API audience, delegated OAuth connection, user-token propagation and role/assignment tests. Maker imports connector into approved solution, binds per-user connection reference, creates the two topics, tests tool allowlist, explicit confirmation, stale context, forbidden operations and independent verification. Export/import privately with connection references and environment variables; no secrets. Actual Copilot solution is not generated, deployed or tested in tenant.

## 5. Monitoring and recovery (WA-033)
Mock timer emits fixed success/failed/disabled markers only; health staleness configurable 5–1440 minutes. Missing expected connector key and backfill-only success must not hide absent poll heartbeat. CI compiles review-only infra/monitor.bicep; both alert rules disabled, scoped to approved workspace and action group. They detect poll failures and missing success over provisional 2h window, not production SLAs; private IT must validate AppTraces shape, sampling, access, cadence and action group delivery before enabling. No automatic provisioning or live alerts. Retain cursor privately, replay on interruption, escalate deleted/expired/unmapped sources. Confirm actual Azure restore separately from synthetic SQLite restoration and SQL compatibility suite.

Reference: Azure Monitor scheduled query rule schema https://learn.microsoft.com/en-us/azure/templates/microsoft.insights/2023-12-01/scheduledqueryrules .

## 6. Go/no-go
Complete authorized SQL/Graph/Entra/Copilot private-dev smoke, actual source mapping and reconciliation, SME approval, production runtime implementation, network/identity/security and restore tests, UAT and written deployment authorization. No live production path or migration, no client acceptance, no production SLA claimed. See [release assessment](../audit/release-readiness.md).

Native operational evidence now has an isolated schema and read-only verified routes; follow [native operational integration](native-operational.md) for the reviewed, explicitly authorized private-dev import. Historical limitations above do not authorize a live deployment.
