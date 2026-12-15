# Chunk 21 — Pre-deployment operational rehearsal
**Frozen candidate:** c4ee74145e2f31be36e5c6f9713fe68dec64e34b (PR #60, CI 49293007758, 12/12 passed). The separate rehearsal branch does not modify that application or its artifacts. All examples invented; no customer data or live Azure access. Production NO-GO.

## Executable rehearsal
The separate Frozen candidate operational rehearsal workflow checks out the frozen application at the exact SHA and runs new QA tests plus existing private activation, outage, historical backfill, agent and recovery tests. Run locally in the frozen checkout with the rehearsal test file outside it:
```sh
APP_MODE=synthetic python -m pytest -q /path/to/rehearsal/qa/test_deployment_rehearsal.py tests/test_private_activation.py tests/test_private_deployment.py tests/test_agents.py tests/test_release_rehearsal.py
APP_MODE=synthetic python -m release.rehearse
```
The scale scenario assumes two modules per line, 152 full days, one waste and quality record per module/day and four machine intervals/day: 1,216 waste + 1,216 quality + 4,864 state records; 15 rotating defect codes. This tests module-level aggregation and synthetic data volume, not a native line hierarchy, actual site throughput or all defect combinations. Expected per module: 152,000 units, 6,080 waste, 4% waste, 22-hour MTBF, 15 Pareto entries, five monthly views and 14 forecast days. VI compliance remains unknown without schedules. Replay must not duplicate facts. Additional regression: reopen DB engine, persistent agent conversation, forbidden cross-scope access, unknown question escalation and idempotent command. Existing tests simulate Graph outage and recovery, backfill mismatch/replay, disabled writes, changed config, role permissions and disposable restore. Preserve actual CI reports; expected values are not test results.

## Image vulnerability review
Workflow downloads exact frozen synthetic API and private API/Functions bundles from successful run 49293007758, verifies inventory and commit, loads but does not start the images, checks image IDs, then scans with Anchore/Grype. Reports include findings by severity and require human review, including unfixed findings and scanner DB date. Scan completion does not mean no vulnerabilities. Review every high/critical finding before any private-dev activation, document disposition in an approved private system; no automatic CVE exceptions. If artifacts expire (28 Dec 2026), stop and use independently preserved verified copies or approved fresh build. No upload to any external registry; scanner requires access to its public vulnerability database. No change to frozen candidate unless a measured defect or approved security remediation requires it.

## Demonstration and operator training
Use isolated synthetic app only, loopback bind, no tenant login or production setting. Follow the existing [training plan](../handover/training.md). Suggested 35-minute demonstration: 5 minutes explain synthetic dataset and N/A; 8 minutes dashboard/weighted KPI/Pareto and history; 8 minutes threshold investigation and technical agent, unknown question → human escalation; 6 minutes independent reviewer and action evidence; 4 minutes forecasting and noncausal scenario; 4 minutes data outage and rollback walkthrough. Trainer explicitly distinguishes mock agent from real Copilot and local demonstration from actual acceptance. A user passes the exercise by identifying stale data, explaining numerator/denominator, respecting equipment scope, escalating unknown guidance, and demonstrating independent review. No live user training claimed.

## Environment and deployment-day checklist
Use existing [example environment](../../infra/private-dev.env.example), [config](../../infra/private-dev.example.json), [masters](../../infra/masters.example.json), [IT access request](../integration/ptc-it-request.md) and [deployment rehearsal](../integration/deployment-rehearsal.md). Do not copy fixture IDs into private environment. Replace placeholders in restricted files outside Git. No secret in command line, public repository or evidence report. All actual settings and permissions subject to approved IT review.

| Phase | Action | Stop condition / owner |
|---|---|---|
| Before change | Private repository; authorized review, exact artifact digest, vulnerability review, approved scope, rollback window and owners | Missing approval or critical finding / project lead |
| Infrastructure | IT verifies private Azure DNS/network/storage/ACR/SQL/Entra, starts exact disabled images, validates Functions host and storage | Public fallback or host failure / IT |
| Database | DBA validates migration and master SQL, separate principal, independent backup/restore, approved schema and grants | Schema/grant/restore mismatch / DBA |
| Read-only smoke | Role-specific permission check; delegated allowed and denied identities; API GET-only contract | Any wrong-scope or unauthorized access / security |
| History | Timer disabled; approved five-month controls, backfill, replay and reconciliation; preserve partial accepted facts | Missing records, mismatched totals or unresolved VI coverage / data owner |
| Copilot | Approved private connector and per-user delegation, read-only evidence, real solution export | Public workaround, scope mismatch or mutation / Power Platform |
| After change | Verify authorized scope, source freshness, health, alerts, user access and actual host; compare accepted data totals, preserve evidence | Stop timer/channel/runtime on critical failure / IT and QA |
| Rollback | Restore prior reviewed image/config only on approval; DBA restore to separate DB as needed; reconcile before switching | Never auto-delete, downgrade or overwrite evidence / DBA and IT |

Operational handover requires actual monitoring ownership, support escalation, named UAT and change approval. Domain writes and live troubleshooting guidance remain disabled pending separate reviewed activation. No production acceptance, actual integration, actual training or signed release authorization inferred from this rehearsal.
