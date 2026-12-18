# Chunk 17 — final engineering validation and private integration execution
**Production NO-GO.** No real tenant calls, production data, approvals, deployments or merges. This candidate remains a draft stacked on #58; #48–49 remain alternate drafts. Repository is public; use generic synthetic information only.

## Observed baseline and remediation
PR #58 head 7a66235a637af949652403579a766892b429d1e8, [CI 49290662218](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49290662218). Python, frontend, container, browser, SQL compatibility, dependency audit, secret scan, infrastructure and synthetic release package jobs were observed successful. Performance failed: 150 requests, 0 errors, overall p95 10,296.91 ms versus 10,000 ms gate; forecast p95 10,439.18 ms. Private-image job was still running when reviewed. Previous #57 had all 12 jobs green; not evidence for #58 or this candidate.
Analytics now reuses reflected table definitions across waste, rejection-status and monthly quality queries within one transaction, not across requests. No metric/data caching, no authorization changes and no relaxed load thresholds. Regression test checks single reflection per request and scenario equality; existing reconciliation, latest-revision and forecast tests remain. Re-run full CI; if latency gate fails again, profile the analytics route and address the measured bottleneck before review. Never replace failed evidence with an earlier green run.

## Reproducible release verification
- Fresh PR CI: run Python/contract/security tests, browser, dependency/secret scan, SQL Server compatibility, infrastructure compile and unchanged 15-user load test. No production SLA claim.
- Release gate downloads both exact-run packages, validates every listed checksum, matching source archive and commit, package-level Python/Node audit results, schema 0007, synthetic migration/restore record and disabled private-image checks. It uploads paired-candidate-validation JSON. This verifies internal consistency, not artifact signing, independent provenance or OS image vulnerability acceptance.
- Authorized reviewer may download both named bundles from the same successful CI run; do not mix attempts or accept expired packages. Run:
```sh
python -m release.validate_candidate reviewed-synthetic reviewed-private REVIEWED_COMMIT
```
Compare both manifest SHA-256 digests against independently recorded approved values. Verify source commit, review actual audit outputs and image inventories, scan operating system/container packages using IT-approved tooling; investigate all findings. Record reviewer and exact artifact privately. Do not load untrusted container images or deploy automatically.
- Local rollback: `APP_MODE=synthetic python -m release.rehearse` (disposable SQLite 0006→0007, separate restore, re-upgrade). Disposable SQL Server CI covers migration and persistent action-review flow; actual Azure SQL PITR and concurrent runtime remain unverified.

## Authorized private-dev execution and acceptance
No commands below authorize access. Follow [IT request](../integration/ptc-it-request.md), [private activation](../integration/private-activation.md), and [deployment rehearsal](../integration/deployment-rehearsal.md). Keep all actual settings, credentials and evidence in approved private systems. Each row begins pending; record actual result, exact candidate/config hash, authorized role/date and evidence reference privately. Stop on failure.

| Step | Execute / acceptance | Owner |
|---|---|---|
| DEV-01 | Confirm private repository, approved review strategy, authorized environment and written change scope. Verify fresh CI + paired manifests. | Project owner / IT |
| DEV-02 | Review Bicep what-if on approved network; validate private DNS, ACR, storage, SQL, Entra and Graph connectivity, Copilot private route. No public fallback. | IT |
| DEV-03 | DBA review initial/upgrade migration and insert-only master SQL, independently reconcile approved master list; separate authorized migration principal; test backup and restore to separate DB. | DBA |
| DEV-04 | Deploy exact disabled images with separate roles. Verify approved config hash, actual host/storage startup and least privilege. Run permission preflight separately for API/ingestion. API smoke with delegated test user; wrong tenant, expiry, denied role and cross-equipment access tests. | IT/security |
| DEV-05 | With timer stopped, independently approve source manifests and five-month controls. Execute backfill, verify all source totals, correction and replay, no duplicates or scheduled checkpoint advancement; validate VI coverage separately. Approve scheduled poll only after reconciliation. | Data owner/SME |
| DEV-06 | Import read-only Copilot connector into approved private dev solution, test real user propagation and denied operations, retain approved export. No domain writes or guidance. | Power Platform/QA |
| DEV-07 | Verify stale/failed source detection and real alert delivery, interruption/recovery, actual restore, security and agreed load tests. | IT/QA |
| DEV-08 | SME approves rules, targets, troubleshooting library and operational boundaries; separate reviewed activation implementation for live domain writes and guidance; full authenticated workflow UAT, signed release/rollback authorization. | SME/business |

Private-dev operator command sequence after explicit authorization and approved configuration, from the appropriate authorized runtime:
```sh
python -m backend.microsoft.deployment_check preflight --authorized-private-dev
# API role only with approved private token file and allowed/denied equipment:
python -m backend.microsoft.deployment_check api-smoke --authorized-private-dev
# Ingest role only, timer stopped, approved private backfill plan/manifests and pinned hashes:
python -m backend.microsoft.backfill
```
Expected preflight status ready_for_private_review; smoke passed; backfill matched_controls (not proof of VI compliance). Any blocked/mismatch result means stop; do not bypass checks. No token in command history or Git. These checks do not replace IT identity review, actual user login or verified grants.

## Handover / release hold
Use [handover index](../handover/index.md), [acceptance record](acceptance.md), [issue matrix](../audit/issue-matrix.md), [consolidated review](consolidated-review.md) and [dependency register](../audit/ptc-dependencies.md). Record private named ownership and support terms, training completion and alert/escalation routes. On failure disable timer/runtime/Copilot channel, preserve diagnostics, previous images/config and backups; no automatic deletion/downgrade. No P0/P1 exception, no release with failed CI, unverified data or unsigned change approval. Actual private integration, domain mutation/guidance activation, UAT and production handover are outstanding.