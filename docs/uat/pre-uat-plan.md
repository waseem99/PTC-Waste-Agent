# Pre-UAT validation and release gates
Scope: WA-034 through WA-037, synthetic only. No customer data or tenant configuration. This plan is not PTC acceptance. Evidence is linked in PR and CI; human QA/IT/SME sign-off is pending.

| ID | Issue | Scenario and expected result | Evidence / owner |
|---|---|---|---|
| D01 | 034 | Import all three source types; duplicate/revision replay never double-counts. Rejected workbook preserves lineage and suppresses new alerts. | tests/test_ingestion*, test_microsoft.py; data QA |
| D02 | 034 | Weighted waste = (40+30)/(1000+500)*100 = 4.666667%; not mean of rates. D-A tag count 50/70 = 71.428571%; tags may overlap, not unique units. | test_pre_uat.py; SME |
| D03 | 034 | 9h window: RUN 7h, two failure transitions, MTBF 3.5h. Observations 12+8 by defect; missing VI schedule/coverage N/A. | test_pre_uat.py, test_quality_admin.py; SME |
| D04 | 034 | Partial/gapped window, zero denominator, stale/future clocks, rejected latest revision, absent defect counts: no fabricated breach. | test_intelligence.py, test_pre_uat.py; data QA |
| D05 | 034 | Five calendar months, 152 reports / 152 observations / 608 state intervals; manifest reconciliation, replay, partial-manifest rejection. | test_microsoft.py, test_predictive.py; data QA |
| A01 | 035 | Concurrent duplicate scans create one case/evaluation; operator assignment and row versions enforce state. | test_pre_uat.py, test_agents.py |
| A02 | 035 | Waste Agent reports exact persisted breach, handoff only observed defect, pinned approved tree. Unknown/free text requests cannot produce unapproved guidance. | test_agents.py |
| A03 | 035 | Superseded source or withdrawn procedure stops current guidance, including replay; human confirms escalation; stale response cannot advance. | test_agents.py |
| A04 | 035 | Independent reviewer only; valid first comparable post-action report; failed measurement reopens; stale baseline prevents closure; recurrence evidence remains. | test_quality_admin.py, test_predictive.py |
| A05 | 035 | Manager imports structured synthetic manifest, separate reviewer signs hash, manager publishes/withdraws; direct legacy publish rejected in verified mode. | test_microsoft.py |
| A06 | 035 | Connector interruption/throttle/delete/invalid revision, checkpoint retained, retry recovery; no bearer leak to download host. | test_microsoft.py |
| U01 | 036 | Filter equipment/UTC window, empty data, desktop/mobile overview and investigations; keyboard control and errors. | frontend/e2e/dashboard.spec.ts |
| U02 | 036 | Historical drilldown, MTBF state charts, 152-day history, 7/14/30-day forecast, scenario assumption, error envelope, sparse-data suppression. | test_predictive.py, browser CI |
| U03 | 036 | Verified mode sign-in gate never loads anonymous dashboard; no persona spoofing. | browser CI and verified API tests |
| S01 | 037 | JWT invalid/expired/wrong role or tenant, cross-equipment and owner access, independent review, replay and stale version. | test_microsoft.py, test_agents.py |
| S02 | 037 | Request size limits, no-store and security headers, no demo writes by default. | test_pre_uat.py |
| S03 | 037 | Dependency advisory checks, secret scan, no auto-deployment. | CI dependency-audit and secret-scan |
| S04 | 037 | 15 concurrent synthetic users, 150 requests mixed short KPI, quality, case, status and five-month analytics. Measure p95/errors/RPS; provisional local gate p95 <=10s and zero errors. Not approved SLA. | qa/load_test.py, CI performance artifact |
| S05 | 037 | SQLite backup/restore and replay; disposable SQL Server migration/domain smoke; Bicep compile/Functions package. | test_microsoft.py, SQL compatibility and infrastructure CI |

## Source cadence and managed route additions

| ID | Expected result | Owner / evidence |
|---|---|---|
| D06 | Hourly partial waste totals reconcile by equipment, timestamp, numerator and denominator; no averaging of rates. | Data QA / waste-hourly.csv |
| D07 | Quality defects reconcile every 15 minutes; an interval with no delivered file is not treated as zero. | Data QA / quality-15min.csv |
| D08 | Hourly and 15-minute streams age independently; duplicate, revised, late and out-of-order observations do not inflate totals. | QA / replay records |
| D09 | Confirm actual source time zone, interval start/end convention, revision identity and missing/zero semantics before accepting real records. | Source owner / source-contract.csv |
| D10 | MTBF = uptime / unplanned downtime stops; no denominator yields N/A. Verify actual UPDT and uptime definitions independently. | SME / machine-states-mtbf.csv |
| A07 | Only explicitly selected defect codes may map to approved actions; samples remain unapproved, unmatched or withdrawn actions cannot execute. | SME / defect-action-scope.csv |
| S06 | Exact managed ZIP, dependency/SBOM/scan, disabled local smoke, API fixture, rollback and load evidence recompute from the same run. | CI managed-release-gate |
| S07 | Custom Functions security hold remains independent; no managed host security, Azure connection, polling or deployment authorization is inferred. | IT / security receipts |

Use [header-only reconciliation templates](reconciliation/README.md) privately. No real results or approval are stored in Git.

## PTC-only acceptance (all pending)
- [ ] IT: private repository, reviewed PR chain, approved environments and identity/network permissions, actual Azure SQL migration/restore, recovery objectives and availability plan.
- [ ] Data owner/SME: approved file/List schemas, source mappings and five-month history; compare independently reconciled totals, denominators, thresholds, VI and MTBF definitions against actual data. Record mismatches privately.
- [ ] AI/SME: actual approved machine-specific libraries, signed content review, real Copilot topics/solution and end-user identity propagation, outage and safe-stop exercise.
- [ ] Authorized users: role-specific dashboard, accessibility and usability review, device/browser matrix, observed forecast performance and accepted criteria.
- [ ] QA/IT: review scan findings and exceptions, agreed workload and production-like environment, identity/tenant penetration tests, private endpoint connectivity, alerts and monitored recovery, rollback rehearsal.
- [ ] Business owner: sign-off WA-038 only after WA-034–037 real acceptance; WA-039 deployment only after authorization, WA-040 training/handover.

Record UAT privately: test ID, environment/version, prerequisite, actual result, expected result, status, evidence link, severity, owner, retest result, sign-off/date. Severity P0 = unsafe/unauthorized or data-loss, P1 = wrong critical result or blocked core workflow, P2 = noncritical defect, P3 = cosmetic. No unresolved P0/P1 for release. Do not publish customer evidence or tenant identifiers. No sign-off inferred from green CI.
