# Consolidated issue-by-issue audit — WA-001–040

> Historical review. Preserve the evidence for the revision described below. Use the [current consolidation record](../release/consolidation.md) for branch decisions.

Audited against GitHub issue bodies and acceptance criteria, 14 December 2026. All 40 issues remain open. **S** = synthetic engineering implementation and corresponding evidence present; **P** = partial / external or business acceptance blocker. These are audit classifications, not issue closures or formal acceptance. Every issue still requires human review. 22 S / 18 P; no production-complete count asserted. PR references identify the canonical stacked path, and 'consolidated' means this branch. See [release evidence](release-readiness.md) and [dependency checklist](ptc-dependencies.md).

| Issue | Status | PR(s) | Implemented / evidence | Outstanding acceptance or limitation |
|---|---|---|---|---|
| [WA-001](https://github.com/waseem99/PTC-Waste-Agent/issues/1) | P | 41 | AGENTS.md, PR template, ignore rules, secret scan | Repository public; protection read denied; owner must make private and configure review gates. |
| [WA-002](https://github.com/waseem99/PTC-Waste-Agent/issues/2) | P | 41 | Architecture, contracts and ADRs | PTC SME/IT must approve actual schemas, calculation rules and exclusions. |
| [WA-003](https://github.com/waseem99/PTC-Waste-Agent/issues/3) | S | 41,53 | Docker, CI, candidate-specific resolved locks and npm integrity lock | Review exact candidate; universal wheel hashes/source-controlled full locks not supplied. |
| [WA-004](https://github.com/waseem99/PTC-Waste-Agent/issues/4) | S | 41,42,47,52 | Invented fixtures, five-month history and worked example tests | Human review of fixture coverage. |
| [WA-005](https://github.com/waseem99/PTC-Waste-Agent/issues/5) | P | 41,50,51 | Dependency register and mock integration checks | Private named owners, actual grants and evidence. |
| [WA-006](https://github.com/waseem99/PTC-Waste-Agent/issues/6) | S | 41–51,53 | Migrations 0001–0007, constraints, SQLite and disposable SQL Server test, local restore | Azure SQL migration/restore acceptance; no destructive downgrade. |
| [WA-007](https://github.com/waseem99/PTC-Waste-Agent/issues/7) | S | 42,50 | Adapters, immutable revisions, active heads, diagnostics, retries | Actual source formats and production quarantine policy. |
| [WA-008](https://github.com/waseem99/PTC-Waste-Agent/issues/8) | S | 42,46 | Waste workbook parsing, totals, tags/channels | Actual workbook and denominator approval. |
| [WA-009](https://github.com/waseem99/PTC-Waste-Agent/issues/9) | S | 42 | Quality observation normalization, timestamps, product scope | Actual SharePoint List/file schema; no image processing. |
| [WA-010](https://github.com/waseem99/PTC-Waste-Agent/issues/10) | S | 42,46 | Machine state normalization, gap/overlap tests | Approved state mapping and interval semantics. |
| [WA-011](https://github.com/waseem99/PTC-Waste-Agent/issues/11) | P | 50 | Read-only bounded Graph drive/item delta, mocked auth/download/retry | Actual site grants; List API/source mapping and tenant smoke; live runner absent. |
| [WA-012](https://github.com/waseem99/PTC-Waste-Agent/issues/12) | S | 43,52 | Weighted KPI and Pareto, reconciliation, unknown/zero handling | SME-approved formula evidence for live use. |
| [WA-013](https://github.com/waseem99/PTC-Waste-Agent/issues/13) | S | 43,52 | Effective-dated target rules, deterministic breach key, replay/stale tests | Approved target values and alert timing. |
| [WA-014](https://github.com/waseem99/PTC-Waste-Agent/issues/14) | P | 46,52 | Synthetic VI and MTBF, planned stops and boundary tests | VI completeness and approved failure/operating-time examples. |
| [WA-015](https://github.com/waseem99/PTC-Waste-Agent/issues/15) | S | 43,46,52 | Case state/version, recurrence, ownership, audit, verified review | Live human role acceptance. |
| [WA-016](https://github.com/waseem99/PTC-Waste-Agent/issues/16) | P | 47,50 | 152-day mock history via normal adapters, reconciliation and replay | Approved five-month historical files/List and counts; actual backfill not executed. |
| [WA-017](https://github.com/waseem99/PTC-Waste-Agent/issues/17) | S | 46,51 | Scoped config drafts/publish, versioned procedure import | Actual approved config and libraries; no delete of historical data. |
| [WA-018](https://github.com/waseem99/PTC-Waste-Agent/issues/18) | S | 44,51 | Dashboard read contracts, filters/paging and evidence | Client contract review. |
| [WA-019](https://github.com/waseem99/PTC-Waste-Agent/issues/19) | S | 46,51,52 | Verified commands, evidence review, replay and stale baseline guards | Approved operational evidence criteria and tenant identity. |
| [WA-020](https://github.com/waseem99/PTC-Waste-Agent/issues/20) | S | 44 | Responsive synthetic dashboard, filter/empty state tests | Authorized user feedback. |
| [WA-021](https://github.com/waseem99/PTC-Waste-Agent/issues/21) | S | 47 | Defect/channel drilldown, lineage, monthly trends/MTBF | Actual source and units review. |
| [WA-022](https://github.com/waseem99/PTC-Waste-Agent/issues/22) | S | 44,45,46 | Case list/detail, agent conversation, action/review controls | User acceptance. |
| [WA-023](https://github.com/waseem99/PTC-Waste-Agent/issues/23) | S | 46,51 | Admin and independent reviewer UI | Live authorized review and UX. |
| [WA-024](https://github.com/waseem99/PTC-Waste-Agent/issues/24) | S | 45,51 | Deterministic mock agent workflow and connector contract | Human review; actual Copilot separately WA-025. |
| [WA-025](https://github.com/waseem99/PTC-Waste-Agent/issues/25) | P | 51,consolidated | Swagger and maker topics, narrow delegated tool API, confirmation and transcript isolation | Actual maker environment, connector/solution import/export, user identity and topic UX smoke; no solution artifact. |
| [WA-026](https://github.com/waseem99/PTC-Waste-Agent/issues/26) | S | 45,51,52,consolidated | Version-pinned tree, withdrawal stop, no fallback to older version, escalation | Actual approved procedure scope WA-027. |
| [WA-027](https://github.com/waseem99/PTC-Waste-Agent/issues/27) | P | 51,consolidated | Synthetic structured import, independent exact-hash approval and withdrawal | Actual PTC procedures, mapping and SME-approved content/path review. |
| [WA-028](https://github.com/waseem99/PTC-Waste-Agent/issues/28) | S | 47,52 | Chronological regression and rolling backtest, error envelope, sparse suppression | Actual history model validation; optional polynomial not required. |
| [WA-029](https://github.com/waseem99/PTC-Waste-Agent/issues/29) | S | 47 | Explicit assumed relative reduction and no-action extrapolation | Real-world intervention validation; no causal claims. |
| [WA-030](https://github.com/waseem99/PTC-Waste-Agent/issues/30) | S | 47,52 | Like-for-like observed post-action comparisons, recurrence, stale review guard | Approved outcomes/measurement policy. |
| [WA-031](https://github.com/waseem99/PTC-Waste-Agent/issues/31) | P | 50,51,53 | Bicep compile, separate identities, SQL compatibility test and strict TLS URL helper | Private network design, Azure SQL runtime, approved what-if/dev smoke; no deploy. |
| [WA-032](https://github.com/waseem99/PTC-Waste-Agent/issues/32) | P | 50,51 | Signed mock Entra tokens, scoped routes, MSAL sign-in gate | Actual end-user SSO, managed identity/connector propagation and access tests. |
| [WA-033](https://github.com/waseem99/PTC-Waste-Agent/issues/33) | P | 50,53 | Mock timer, leases, recovery, redacted health, local restore | Live schedule, monitoring/alerts, approved recovery objectives and Azure restore. |
| [WA-034](https://github.com/waseem99/PTC-Waste-Agent/issues/34) | P | 52 | Synthetic data reconciliation and UAT matrix | Actual formula/data sign-off. |
| [WA-035](https://github.com/waseem99/PTC-Waste-Agent/issues/35) | P | 52,consolidated | Synthetic agent workflow, stale evidence, prompt isolation tests | Real Copilot channel UAT and SME-approved guidance. |
| [WA-036](https://github.com/waseem99/PTC-Waste-Agent/issues/36) | P | 52 | Synthetic browser/predictive tests | Authorized user review and actual forecast accuracy. |
| [WA-037](https://github.com/waseem99/PTC-Waste-Agent/issues/37) | P | 52,53 | Dependency and secret scans, local 15-user load and recovery | Production-like capacity/security/pen test and recovery validation. |
| [WA-038](https://github.com/waseem99/PTC-Waste-Agent/issues/38) | P | 53 | Acceptance checklist, structural release gate, NO-GO record | Named authorized approvers and signed real UAT. |
| [WA-039](https://github.com/waseem99/PTC-Waste-Agent/issues/39) | P | 53 | Exact synthetic release bundle, migration/restore rehearsal and runbook | Production runtime, private environment protection, authorized release and live smoke. |
| [WA-040](https://github.com/waseem99/PTC-Waste-Agent/issues/40) | P | 53 | Role guides, training agenda, support/ownership checklist | Actual training, named support contacts/terms and accepted handover. |
