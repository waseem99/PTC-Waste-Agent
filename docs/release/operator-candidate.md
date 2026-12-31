# Operator review candidate · internal only

**Hold for review.** QA remains on #102. The only proposed candidate is the head of #115 on #114. Record its full commit, CI run and browser artifact together in the PR evidence section. Any change to the head invalidates prior acceptance. The release lead owns the freeze. Human approval is pending. No merge, deployment, cloud change or issue closure is authorized.

## Included revisions

These are consecutive review heads. Validate the chosen checkout with `git rev-parse HEAD` and `git merge-base --is-ancestor` for each listed commit. A mismatch stops review. Keep test results separate by profile.

| PR | Head | Included change |
| --- | --- | --- |
| [#102](https://github.com/waseem99/PTC-Waste-Agent/pull/102) | `aa0df3e8657ee8c2ef7af93e582661eccbf64dd2` | Answer compound questions and reassess four-line investigations |
| [#103](https://github.com/waseem99/PTC-Waste-Agent/pull/103) | `05f177e85b35a188304a450872dd63ed5dbece27` | Monitor synthetic shifts and guide evidence-based investigations |
| [#104](https://github.com/waseem99/PTC-Waste-Agent/pull/104) | `bb4638a946b06fe1fcb5373103af5b9e12969630` | Coordinate three agents, shift forecasts and guided inspections |
| [#105](https://github.com/waseem99/PTC-Waste-Agent/pull/105) | `68a47114ce99de950d9cab961dfd74927077e234` | Investigate rising waste, reconcile signals and compare shift outcomes |
| [#106](https://github.com/waseem99/PTC-Waste-Agent/pull/106) | `a7d302bc9a0b7ae9477d690d43359103acf531f1` | Rehearse a shift, review prior actions and monitor offline imports |
| [#107](https://github.com/waseem99/PTC-Waste-Agent/pull/107) | `092ee8a8d63a8d9bbf44af9824f81c2c15bd4372` | Coordinate autonomous shift investigations, handover and verification |
| [#108](https://github.com/waseem99/PTC-Waste-Agent/pull/108) | `41efd4ab61880ba9a1dada97be8b5638d1283145` | Run an isolated factory demo through intervention, verification and recurrence |
| [#109](https://github.com/waseem99/PTC-Waste-Agent/pull/109) | `6948d6553a06e5d3e0261577ee337913fc057f27` | Coordinate predictive investigations and adaptive operator conversations |
| [#110](https://github.com/waseem99/PTC-Waste-Agent/pull/110) | `4fca8709f93c2f702e9c7b1cd899e650b23aeaf3` | Simulate unscripted factory shifts and benchmark agent decisions |
| [#111](https://github.com/waseem99/PTC-Waste-Agent/pull/111) | `75be3f07a691360d615a3cfdfcf2f690f9014f4f` | Select shift forecasts and investigate competing evidence automatically |
| [#112](https://github.com/waseem99/PTC-Waste-Agent/pull/112) | `0f300fe48d91c0110e2faba13d0642a124ec1664` | Guide operator conversations across inspections and report arrivals |
| [#113](https://github.com/waseem99/PTC-Waste-Agent/pull/113) | `4fda851d7a32428c08979612476c7dd903656fae` | Compare autonomous strategies across multi-defect shifts |
| [#114](https://github.com/waseem99/PTC-Waste-Agent/pull/114) | `c1bfc3e5a63a6e9645f27cb7603b103b48aadac1` | Integrate Azure Responses with operator investigations |
| [#115](https://github.com/waseem99/PTC-Waste-Agent/pull/115) | See exact SHA in PR | Consistent questions, signed console, durable observer and offline acceptance |

## Review and reversal

Run the [acceptance procedure](../uat/operator-acceptance.md). Record the synthetic transcript, case trace, checks, image scan outcomes and unresolved exceptions against the same revision. Review [ADR 0044](../adr/0044-operator-acceptance.md) and [provider limits](../uat/azure-responses.md). Security owns the excluded custom Functions image. Keep its gate visible. A passing worker build cannot clear that gate. The identity lead owns authorization. Operations owns observer lag, stale reports and recovery. Quality owns procedure validity and measured action review.

Stop the disposable observer and test processes to reverse this exercise. Remove the two opt-in flags, retain only redacted results and discard the isolated fixture. No schema change. Preserve prior environments and their matching databases. Store real source files, access grants, mapping decisions and approvals privately.

## Open issue register

Each issue remains open until its acceptance criteria and linked evidence have been reviewed. This table lists the next decision or proof for each. Owners are proposed roles. The PR evidence covers synthetic tests only.

| WA issue | Owner | Remaining acceptance |
| --- | --- | --- |
| [WA-001 Repository governance and execution setup](https://github.com/waseem99/PTC-Waste-Agent/issues/1) | Release lead | Review governance and approve repository controls separately. |
| [WA-002 Confirm architecture and source contracts](https://github.com/waseem99/PTC-Waste-Agent/issues/2) | Architecture | Confirm source formats, retention and deployment design. |
| [WA-003 Establish local monorepo and CI](https://github.com/waseem99/PTC-Waste-Agent/issues/3) | Engineering | Review clean build results and resolve the image gate. |
| [WA-004 Create synthetic fixtures and expected results](https://github.com/waseem99/PTC-Waste-Agent/issues/4) | QA | Review invented totals and browser transcript. |
| [WA-005 Track external access and business prerequisites](https://github.com/waseem99/PTC-Waste-Agent/issues/5) | Delivery lead | Record access, data ownership and business decisions privately. |
| [WA-006 Core SQL schema and migrations](https://github.com/waseem99/PTC-Waste-Agent/issues/6) | Data lead | Check migration 0008 and restore against an approved target. |
| [WA-007 Ingestion runtime and lineage](https://github.com/waseem99/PTC-Waste-Agent/issues/7) | Data lead | Witness lineage and duplicate handling against actual deliveries. |
| [WA-008 Waste Excel report adapter](https://github.com/waseem99/PTC-Waste-Agent/issues/8) | Data lead | Reconcile incremental file ranges and corrections to source totals. |
| [WA-009 Quality observation adapter](https://github.com/waseem99/PTC-Waste-Agent/issues/9) | Quality | Approve observed slots and missing observation handling. |
| [WA-010 Machine state adapter](https://github.com/waseem99/PTC-Waste-Agent/issues/10) | Operations | Validate state transitions, planned exclusions and crossing stops. |
| [WA-011 Microsoft Graph production connector](https://github.com/waseem99/PTC-Waste-Agent/issues/11) | Integration | Require consent and validate scoped retrieval, retry and replay. |
| [WA-012 Waste KPI calculation and Pareto](https://github.com/waseem99/PTC-Waste-Agent/issues/12) | Analytics | Sign off weighted rates and Pareto against named examples. |
| [WA-013 Target rules and breach evaluation](https://github.com/waseem99/PTC-Waste-Agent/issues/13) | Operations | Approve effective limits, severity and deduplication. |
| [WA-014 Quality and MTBF calculations](https://github.com/waseem99/PTC-Waste-Agent/issues/14) | Quality | Reconcile compliance and uptime per qualifying stop. |
| [WA-015 Case state machine and audit](https://github.com/waseem99/PTC-Waste-Agent/issues/15) | Workflow | Review signed transitions, restart and audit trail. |
| [WA-016 Historical backfill and reconciliation](https://github.com/waseem99/PTC-Waste-Agent/issues/16) | Data lead | Reconcile five months and prove a repeated load adds no rows. |
| [WA-017 Admin versioned target, defect and procedure APIs](https://github.com/waseem99/PTC-Waste-Agent/issues/17) | Admin lead | Review version approvals, overrides and withdrawal controls. |
| [WA-018 KPI, trends and case read APIs](https://github.com/waseem99/PTC-Waste-Agent/issues/18) | API lead | Review scope and reconciliation of read models. |
| [WA-019 Agent tool write APIs and verification](https://github.com/waseem99/PTC-Waste-Agent/issues/19) | Identity | Verify owner checks and independent review with approved identities. |
| [WA-020 Dashboard shell and quality overview](https://github.com/waseem99/PTC-Waste-Agent/issues/20) | UX lead | Witness line selection and drilldown on target devices. |
| [WA-021 Pareto, trends, MTBF and drilldowns](https://github.com/waseem99/PTC-Waste-Agent/issues/21) | Analytics | Reconcile trend and hourly versus distinct stop counts. |
| [WA-022 Investigation and corrective action UI](https://github.com/waseem99/PTC-Waste-Agent/issues/22) | Workflow | Witness action entry, rejection and resumption. |
| [WA-023 Administration and quality review UI](https://github.com/waseem99/PTC-Waste-Agent/issues/23) | Quality | Approve role separation and review workflow. |
| [WA-024 Copilot agent contracts and mock adapter](https://github.com/waseem99/PTC-Waste-Agent/issues/24) | Agent lead | Review the scoped local transcript, holds and role tests. |
| [WA-025 Copilot Studio agents and real connector](https://github.com/waseem99/PTC-Waste-Agent/issues/25) | Integration | Decide channel scope and verify the actual approved connector. |
| [WA-026 Approved procedure retrieval and guided troubleshooting](https://github.com/waseem99/PTC-Waste-Agent/issues/26) | Operations | Validate guided checks against signed procedures. |
| [WA-027 Load approved action library and validate paths](https://github.com/waseem99/PTC-Waste-Agent/issues/27) | Quality | Supply and approve the versioned library and withdrawal paths. |
| [WA-028 Forecast computation and backtesting](https://github.com/waseem99/PTC-Waste-Agent/issues/28) | Analytics | Backtest using held-out site history and approved tolerances. |
| [WA-029 With-action and without-action scenarios](https://github.com/waseem99/PTC-Waste-Agent/issues/29) | Analytics | Validate scenario assumptions and prohibit unsupported savings claims. |
| [WA-030 Action effectiveness and report evidence](https://github.com/waseem99/PTC-Waste-Agent/issues/30) | Quality | Confirm first eligible post-action evidence and failed review behavior. |
| [WA-031 Azure IaC and environment configuration](https://github.com/waseem99/PTC-Waste-Agent/issues/31) | Cloud lead | Approve architecture and validate isolated environment settings. |
| [WA-032 Entra SSO and API authorization](https://github.com/waseem99/PTC-Waste-Agent/issues/32) | Identity | Test tenant grants, revoked access, sign-out and denied scope. |
| [WA-033 Scheduling, monitoring and recovery](https://github.com/waseem99/PTC-Waste-Agent/issues/33) | Operations | Witness scheduler, alerts and restart on the approved platform. |
| [WA-034 Data integrity and KPI UAT](https://github.com/waseem99/PTC-Waste-Agent/issues/34) | QA | Obtain signed KPI and source reconciliation. |
| [WA-035 Agent workflow end-to-end UAT](https://github.com/waseem99/PTC-Waste-Agent/issues/35) | QA | Witness complete assigned action through independent verification. |
| [WA-036 Frontend and predictive UAT](https://github.com/waseem99/PTC-Waste-Agent/issues/36) | QA | Accept phone and desktop navigation and forecast calibration. |
| [WA-037 Security and performance review](https://github.com/waseem99/PTC-Waste-Agent/issues/37) | Security | Resolve failing image coverage and approve load and recovery evidence. |
| [WA-038 Consolidated UAT sign-off and release decision](https://github.com/waseem99/PTC-Waste-Agent/issues/38) | Release lead | Collect consolidated UAT and explicit release decision. |
| [WA-039 Production deployment and rollback readiness](https://github.com/waseem99/PTC-Waste-Agent/issues/39) | Operations | Hold rollout until authorized rehearsal, recovery and change approval. |
| [WA-040 Training, handover and operational support](https://github.com/waseem99/PTC-Waste-Agent/issues/40) | Support lead | Witness training, ownership transfer and support handover. |
