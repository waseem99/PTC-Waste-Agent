# Standalone report worker review

This branch does not replace the current VM build. Do not change the QA target.
Only synthetic data is supported in the candidate. No cloud credentials are
needed. Do not place manifests, exports, identities or customer configurations
in the repository, logs, build artifacts or image.

## Offline rehearsal

From the project root on Linux amd64 with Python 3.12, use a clean virtual
environment. Set no database URL, tenant settings or connector credentials.

```sh
python -m pip install --only-binary=:all: --require-hashes -r worker/requirements.lock
APP_MODE=synthetic python -m worker --feed quality --mode validate
APP_MODE=synthetic python -m worker --feed waste --mode validate
APP_MODE=synthetic python -m worker --feed quality --mode synthetic
APP_MODE=synthetic python -m worker --feed waste --mode synthetic
```

Validation parses the in-memory fixtures only. Synthetic runs create, migrate
and discard a temporary SQLite database, with the same four equipment keys
used by the demo. A fresh synthetic execution should report four machines,
one accepted source, zero rejections and a successful exit. It never touches
the dashboard database. Use the development environment for pytest.

```sh
python -m pytest -q tests/test_worker.py tests/test_scheduled_source_review.py
python -m pytest -q tests/test_microsoft.py tests/test_private_deployment.py
```

A successful no-op means the due window is complete or leased to a peer.
Repeated busy outcomes need investigation. A failed source exits nonzero.
A successful empty delta can still be stale. The freshness flag checks four
machines and the age of active evidence. It cannot prove continuous quality
coverage or replace source reconciliation. Never convert absent rows to zero.

## Timing and recovery

| Feed | UTC cron | Expected checks in 30 days | Initial p95 target |
| --- | --- | ---: | ---: |
| Quality | `*/15 * * * *` | 2,880 | Under 300 s |
| Waste | `0 * * * *` | 720 | Under 480 s |

One replica, one completion, 1 vCPU, 2 GiB, 600-second hard timeout. A
540-second internal budget limits new work and retry delays. Platform retries
start at zero. Graph bounds transfers, retries throttling and rechecks the
revision. Files are capped at 5,000,000 bytes, expanded workbooks at 40,000,000
bytes and sheets at 10,000 data rows. Workbook formulas and macros are rejected.
Do not raise limits before benchmarking representative samples.

Within a serialized SQL transaction the worker checks the due window and
takes a 15-minute source lease. It renews at file boundaries and checks
ownership before writes and checkpoint completion. A run crossing a boundary
does not consume the next tick. Each valid file commits atomically. A partial
failure retains the old cursor. The next run repeats the bounded delta and
deduplicates already committed revisions. Expired runs become interrupted.
A missing, deleted or rejected file requires investigation. Never clear the
cursor automatically. Review offline backfill and controls separately if a
delta expires. Rejected revisions retain diagnostics. Keep original files in
the approved private source pending review.

## Candidate review

The worker-image job resolves a base digest, installs only hashed wheels,
checks installed versions, runs the sealed image offline as UID 10001 and
tests its ODBC driver against a disposable internal SQL Server. The separate
SQL compatibility job exercises both feeds and repeat claims. CI verifies
the image ID, Python audit, native RPM coverage, scanner database, CycloneDX
inventory, scan receipts and the exact saved image. Only review evidence is
produced. The worker-review job downloads and verifies the same-run bundle.
The worker-engineering-gate job rechecks both API images, the worker, SQL
checks and API load evidence. A failed legacy matrix must be fully explained
by a verified hold on the excluded custom Functions image.

```sh
python -m release.worker_review verify REVIEW_DIRECTORY FULL_GIT_SHA CI_RUN_ID
```

Use an authenticated same-run artifact and verify its external artifact digest.
Reject mixed runs, unexpected files, audit skips, missing evidence or high,
critical and unknown scan matches. Never use a legacy Functions pass as a
worker pass or a worker pass as approval for an API. Before any promotion
require independent signed provenance for the selected registry manifest,
the matching API evidence, approved infrastructure diff, security review and
human release authorization. A local config ID differs from a registry digest.
Rebuild and rescan when base, ODBC or dependencies change.

## Azure design for later review only

1. For a new Jobs-only foundation set `includeFunctions=false` in
   `infra/main.bicep` and pass the empty Functions output to
   `infra/private-network.bicep`. This omits the Functions
   plan, host identity, blob-owner grant and host-only endpoints. Storage for
   staging remains. Existing resources require a separate inventory and
   retirement decision. Never run a destructive complete-mode deployment.
2. Review `infra/jobs.bicep` against an approved registry, three distinct
   existing identities in the same resource group and a VNet-integrated
   Consumption environment. A new environment needs a dedicated delegated
   subnet of at least /27. Verify private DNS for SQL, registry and vault,
   required platform egress, restricted Graph and signed download hosts, and
   private workspace routing. Restrict job start, image and command overrides.
   No identity grants are created by the Jobs module. Both identity types are
   withheld from application code during synthetic rehearsals.
3. The default trigger is manual. Even the optional scheduled rehearsal
   uses only temporary synthetic storage. The image contains REVIEW_ONLY,
   which blocks the private entry point regardless of runtime flags. It must
   never be promoted as a live ingestion image. Review disabled alerts in
   `infra/jobs-monitor.bicep` against the actual resource-specific console
   log schema. Test missing success, stale observations, busy leases,
   failures, RSS and runtime alerts before enabling schedules.
4. For a future **separately reviewed** private build, establish tenant
   compatibility, a pull-only registry identity and one managed identity per
   feed. Allow only explicitly selected Graph resources with read access.
   Verify sibling access denial. Require a hash-bound combined manifest,
   matching per-feed identity and approved four-machine equipment digest.
   Use `worker_policy` for the SQL permission matrix and test denial of
   cross-feed writes, DDL, privileged roles and unauthorized sources.
   The private adapter uses the existing ingest activation checks and schema
   0008. Only canonical mappings are supported. Real file layout, categories,
   publication lag, time zone, correction behavior and data controls require
   approved examples. No production runtime is enabled.
5. Measure cold startup, download, processing, SQL writes, retries and peak
   memory and disk for typical and largest batches. Target under 70% of RAM
   and temporary storage. Monthly replica-seconds equal 2,880 times average
   quality seconds plus 720 times average waste seconds, plus retries and
   manual executions. Apply regional CPU and memory rates, shared remaining
   grants and incremental registry, network, logging and storage charges.
6. Future cutover needs approval, one active writer, preserved checkpoints,
   drained leases and a controlled manual reconciliation first. On failure
   stop new starts, drain running replicas and preserve evidence. Hold pending
   review if there is no approved prior digest. Never restore a quarantined host.

## Separate review of the two Jobs candidate archives

After the worker engineering gate, obtain its trusted JSON receipt independently from the same reviewed CI run. Use an empty local directory with only the private API archive `api-image.tar.gz` and the Jobs archive `worker.tar.gz` from that run. Keep the receipt outside that directory.

```sh
python -m release.worker_pair "$PAIR_DIRECTORY" "$TRUSTED_WORKER_RECEIPT" "$FULL_COMMIT" "$RUN_ID"
```

The gate binds each role to its reviewed image ID and archive checksum. It rejects duplicate IDs, swapped role evidence, failed scans and reuse of the excluded Functions archive. The offline check rejects changed files, symlinks, extra files, a mismatched run or any authorization claim. It assumes a trusted original receipt. Keep the legacy scan and its findings under separate review. This check never loads an image and grants no permission to deploy.
