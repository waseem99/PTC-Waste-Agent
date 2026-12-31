# Chunk 18 — CI stabilization and final engineering gate

**Production NO-GO.** Candidate engineering evidence is synthetic. No live tenant connection, private data, human approval, merge, or deployment.

## Verified PR #59 baseline (14 December 2026)

Exact head b8d6951338df05183f051d9528b38231a05242fe; [Foundation CI 49291617308](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49291617308) completed successfully. All 12 jobs passed. Python: 148 passed, one opt-in SQL test skipped and four warnings; separate disposable SQL Server job: two passed. Browser, infrastructure, secret scan, Python/Node dependency policy, local recovery rehearsal and private image packaging succeeded. Package verification job downloaded both packages and successfully checked their internal checksums, source equality, dependency reports and recovery/disabled-host evidence. Seven unexpired artifact metadata records were observed, including paired-candidate-validation 16753463344, private-dev-deployment-review 16753488330 and synthetic-release-candidate 16752779549. Actual independent manifest digest review and OS/container vulnerability review are still required. No production capacity or service-level claim.

| Local 15-user benchmark | #58 failed | #59 passed |
|---|---:|---:|
| Requests | 150 | 150 |
| Errors | 0 | 0 |
| Overall p95 ms | 10296.91 | 2223.68 |
| Forecast p95 ms | 10439.18 | 2401.21 |
| Overall p95 gate ms | 10000 | 10000 |

Observed improvement approximately 78.4% overall p95; different CI runners may vary. Threshold unchanged.

## Additional controls in this candidate

All twelve jobs check out exact PR head or push SHA. Release gate rejects PRs whose reviewed base is not an ancestor of that commit. If base advances/diverges, update the candidate through authorized review and rerun; do not bypass. Fresh CI is required on any merged main revision. The release gate independently reads the downloaded performance report and paired package validation JSON, rejects missing routes, wrong request counts, errors, altered thresholds, invalid latency values, mismatched commit, missing evidence and false production claims. The same artifact includes candidate-validation.json and final-engineering-gate.json. Offline receipt validation now requires that paired-validation artifact. Tests use invented receipts only. These checks establish engineering consistency, not trusted provenance or actual signatures. Do not combine run attempts; use a fresh complete CI run if artifacts expire or jobs need rebuilding. Review and verify the actual packages and independent digest approvals before integration.

## Activation checklist (all live gates pending)

1. Repository owner: private visibility, protected main, required reviewers and CI; approve one canonical merge strategy, retain alternate #48–49 for disposition. No live config in public Git.
2. IT: approved private development scope, separate API and ingestion identities, private Azure SQL, storage, network, DNS, ACR, Entra and Copilot route; validate deployment what-if and actual host boot with disabled runtime/timer.
3. DBA: approved schema and masters, separate migration principal, least privilege, tested backup and restore to separate DB. Run role-specific permission preflight.
4. Security: pinned approved config and manifests, actual delegated user login, positive/negative role/scope/tenant/expiry tests; private API GET-only smoke. No source writes, public fallback or operational guidance.
5. Data owner/SME: approve source mappings and five-month independent controls, rules, targets, actual VI coverage and MTBF definitions; reconcile historical ingest and replay before schedule activation. Actual data remains private.
6. Power Platform: real private read-only connector, per-user identity, denied mutations, controlled solution export/import. Approved procedures and separately reviewed domain-write/guidance activation remain required for full workflow UAT.
7. QA/IT/business: actual monitoring/alerts, interruption recovery, restore, security/OS scan, capacity, accessibility, forecast and authenticated workflow UAT; resolve critical issues, approve release/change/rollback and handover independently.

Execute in order using [final validation runbook](final-validation.md), [private activation](../integration/private-activation.md), [deployment rehearsal](../integration/deployment-rehearsal.md), [IT request](../integration/ptc-it-request.md) and [acceptance record](acceptance.md). Stop on blocked results, disable runtime/timer/channel and preserve approved prior versions. No automatic destructive rollback, no production mode. All external acceptance remains pending, as do independent human review, artifact provenance/signing and private release authorization. This document records prior #59 evidence, not fresh CI success for its own commit.
