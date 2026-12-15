# PTC IT handover — integration and release review
**15 December 2026 | DRAFT FOR IT REVIEW | NOT AUTHORIZATION TO DEPLOY**

## 1. Release identity and decision
- Frozen baseline: PR #60, c4ee74145e2f31be36e5c6f9713fe68dec64e34b. Engineering CI passed; container security findings remain.
- Remediation candidate: PR #63, a31a94a8c588af084631dacfff796eab1f104655, Foundation CI run [49464615240](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49464615240). CI has now completed with security-policy failure; see section 7 for verified results. No security clearance or production freeze.
- Earlier rehearsal: run 49459621965 (32 tests passed; local Azurite Functions startup/restart and anonymous denial passed). Earlier hardened build run 49463933972: 173 Python, four additional operational and two SQL tests passed; 150 HTTP requests, zero errors, p95 2.20s. Private image packaging failed; corrected in current candidate; fresh results required.
- **NO-GO** for activation. This documentation branch is not an application release or a merge request. Preserve exact candidate SHA while CI completes. No risk acceptance, production deployment or actual PTC access is recorded.
- Full production domain writes and technical guidance are intentionally disabled. The private-dev candidate is for approved integration only, not production-ready agent activation.

## 2. IT inputs and accountable teams
| Owner | Required provision / approval |
|---|---|
| PTC IT/network | Private repository and protected review gates; approved dev resource group, subnet, DNS, private ACR/storage/Key Vault/App Service/Functions, Monitor; cost and regional/SKU review |
| DBA | Separate Azure SQL dev DB, collation and migration review, managed identities with limited grants, backup/PITR and independent restore |
| Entra/security | Approved tenant/API/SPA/connector registrations, roles, delegated scope, test accounts with allowed/denied equipment, token and network tests, security disposition |
| SharePoint/data owner | Read-only selected-site Graph access; Quality VI, Partial Waste, Machine States schemas and five-month actual history, source controls and freshness |
| SME | Four lines, eight modules, initial 15 defect types, mapping, units, targets, VI and MTBF definitions, approved machine-specific troubleshooting and escalation rules |
| Power Platform | Copilot Studio license, dev environment, maker access, private user-delegated connector, solution export/import and channel security |
| QA/business/support | Named authorized UAT users, sign-off, agreed release window, rollback and support owners |

See [detailed IT access request](../integration/ptc-it-request.md). Share actual identifiers, records and approvals only through PTC-approved private channels; no credentials or real settings in public GitHub.

## 3. Candidate inspection and evidence
After CI completes, obtain exact-commit artifacts from its verified run; require all engineering, image-security and aggregate release jobs successful. A skipped gate is a failure of readiness. Independently confirm source commit, manifest digests and archive inventory. Review all three CycloneDX SBOMs, Grype JSON and per-package triage. Review unknown severities and any scanner errors. Zero unresolved high/critical matches required by current CI; no risk exception is implemented or approved.

From reviewed candidate checkout, offline only:
```sh
git rev-parse HEAD
python -m release.verify reviewed-synthetic
python -m release.private_bundle verify reviewed-private
python -m release.validate_candidate reviewed-synthetic reviewed-private "$CANDIDATE_SHA" > candidate-validation.json
python -m release.final_gate candidate-validation.json reviewed-performance/load.json "$CANDIDATE_SHA"
sha256sum reviewed-synthetic/manifest.json reviewed-private/manifest.json
```
For final_gate save validate_candidate output to candidate-validation.json first. Set CANDIDATE_SHA from the independently approved exact commit, not a floating branch. Review candidate-security-{synthetic-api,private-api,private-functions} artifacts, including gate.json, findings.json, triage.json and sbom.cdx.json; verify SHA-256 and image ID matches. Local checksums do not establish provenance. Retain approved archives, evidence and approvals in restricted storage before CI expiry. No cloud push until approved. No synthetic image for PTC runtime.

## 4. Configuration and gated private-dev commands
Templates: [environment](../../infra/private-dev.env.example), [private config](../../infra/private-dev.example.json), [masters](../../infra/masters.example.json), [network/activation](../integration/private-activation.md), [deployment rehearsal](../integration/deployment-rehearsal.md). The example database name and IDs are deliberately not valid approved deployment settings. Create separate API and ingestion approved config files outside code, restricted read-only; use real approved dev DB name waste_dev_<suffix>, approved reference, SHA-256, separate identities. Keep APP_MODE and CONNECTOR_MODE disabled, timer disabled, no DATABASE_URL/demo flags. Do not use synthetic seed or auto-DDL.

Only after written IT/security approval and accepted artifacts: review Bicep what-if; IT provisions private resources and pushes exact verified private images to approved ACR, records registry digests. DBA backs up and tests separate restore, applies reviewed migration with separate principal. For approved master manifest generate SQL for DBA review:
```sh
python -m backend.microsoft.master_plan --config /private/approved.json --masters /private/masters.json --output /private/master-review.sql
```
In separately authorized API and ingest runtimes, after approved private-dev role settings:
```sh
python -m backend.microsoft.deployment_check preflight --authorized-private-dev
```
With timer disabled, separately approved source manifests and independently reconciled five-calendar-month controls, run authorized backfill only with the exact flags and files in deployment rehearsal:
```sh
python -m backend.microsoft.backfill
```
No checkpoint advance for backfill; reconcile each source and review unknown VI coverage. After authorization of scheduled manifest, enable ingestion only. Test delegated allowed/denied accounts with restricted token file, then delete file:
```sh
python -m backend.microsoft.deployment_check api-smoke --authorized-private-dev
```
Validate real private Functions storage/host/managed identity/network, read-only Copilot connection and solution export. No public endpoint fallback or domain mutation. Real UAT and production-capable activation release remain pending.

## 5. Handover checklist (all actual approvals pending)
- [ ] Private repository, approved PR chain and exact accepted artifact IDs/digests
- [ ] Fresh candidate engineering and security CI, SBOM/provenance review, no unresolved P0/P1
- [ ] DEV-01–08 actual authorized private-dev acceptance, five-month data reconciliation
- [ ] Actual Copilot Studio and approved procedure library; separate reviewed domain activation
- [ ] Role-scoped UAT, security tests, live recovery, operator training
- [ ] Signed change and rollback window; named monitoring, support and escalation owners
- [ ] Written business, SME, QA, IT/security and DevOps approval for production-capable exact release

Approval and evidence records must be stored privately. No waiver, automatic deployment or claim of acceptance by this checklist.

## 6. Rollback
On incorrect metric, security scope breach, missing data, unsafe guidance or failed smoke: disable timer, connector, channel and affected runtime; preserve redacted evidence. Notify IT/security, DBA and business owner. Restore prior reviewed image/config/solution only on approved compatible version; DBA restore into separate DB if required, reconcile subsequent transactions/checkpoints before switch, no destructive downgrade. Repeat smoke, verify source lineage and restore decision privately.

Reference: [release acceptance](../release/acceptance.md), [deployment runbook](../release/deployment.md), [operations](operations.md), [training](training.md), [security hardening](../release/security-hardening.md), [readiness](../release/final-readiness.md). No new contractual support commitments or dates established.


## 7. Verified engineering and security decision — 15 December 2026
Run [49464615240](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49464615240) completed with failure for exact commit a31a94a8c588af084631dacfff796eab1f104655. All 11 pre-security jobs passed, including private-image packaging. Python 174 passed (1 opt-in skipped), operational 4 passed, SQL 2 passed; 150 requests, zero errors, p95 3074.23 ms. Three exact-image security jobs failed by policy; aggregate release-gate skipped. No paired-candidate-validation artifact. No production approval.

| Image | Baseline critical/high | Current critical/high | Fixed version available among remaining matches | SBOM components |
|---|---:|---:|---:|---:|
| Synthetic API | 0/89 | 0/58 | 0 | 2885 |
| Private API | 19/122 | 11/83 | 0 | 3690 |
| Private Functions | 26/195 | 26/191 | 5 | 17441 |

Total high/critical matches 451 → 369 (82 fewer, 18.18%). Counts are scanner matches, not unique CVEs, and count change is not proof of individual remediation. Private API 29 unknown-severity and Functions 40 unknown-severity matches require review. Grype version 0.110.0. Exact verified image IDs and SBOM/report SHA-256 are in each gate.json; scanner reports and nonempty SBOMs generated. No independent package-level applicability or complete SBOM audit claimed.

Evidence inventory (run 49464615240):
- Synthetic image bundle 16844870994; expires 29 Dec 2026 04:40:39 UTC.
- Private image bundle 16843854524; expires 29 Dec 2026 04:43:35 UTC.
- Security artifacts: synthetic API 16844836960, private API 16843538439, Functions 16844458621; all expire 15 Mar 2027 04:38:19 UTC.
- Performance 16843353229; browser 16843094644; dependency audit 16844244658; infrastructure 16844271783.
- Preserve approved evidence privately before expiry; these artifacts are review-only and not approved for activation.

Required next action: security reviewer opens exact Functions triage.json, identifies the five reported fixed-version matches, checks vendor-supported remediation and actual package provenance, reruns exact-image regression/scans if change approved. Remaining 364 matches have no fixed version listed by this scanner; verify applicability and upstream advisories rather than assuming no fix exists. No blind OS upgrades, forced vendor host substitutions, suppressed findings or self-approved exceptions. Existing policy remains strict. Production-capable release and PTC infrastructure/access/licensing, live integrations, named owners, UAT and authorized change window are still unconfirmed. Preserve candidate for review, not as security-cleared release. No new application change in this decision.
