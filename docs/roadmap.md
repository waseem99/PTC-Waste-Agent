# Execution roadmap

WA-024 guided corrections now require [a server-validated recheck](adr/0058-corrective-action-verification.md) before the two simulated follow-ups and independent review.

WA-024 operator review follows [ADR 0056](adr/0056-operator-diagnosis.md). Test the Quality handoff, interrupted checks and verification on synthetic data. Plant targets, tag mappings and component positions still require validation.

Use the [consolidation review](release/consolidation.md) for the current baseline. The gates below track project scope. A passing synthetic test does not complete private integration or authorize release.

| Gate | Deliverables | Exit evidence |
|---|---|---|
| G0 Foundation | Governance, ADRs, local boot, CI, synthetic fixtures, migrations, external dependencies | Clean clone and green tests; contracts documented |
| G1 Vertical slice | Report ingestion, metrics, target breach, dashboard, case state and mock agents | Synthetic end-to-end demo with replay-safe case creation |
| G2 Feature completion | All adapters, historical backfill, MTBF, admin, forecasts, real Copilot, auth and Azure | Approved contracts and live integration tests where access exists |
| G3 Validation | Reconciliation, workflow, UI, security and load tests | Recorded UAT evidence and critical defects resolved |
| G4 Release | Approved deployment, rollback, training and handover | Named human sign-off; production smoke test |

Parallel lanes: lead/DevOps, data/backend, frontend, agent integration, QA. Stable WA IDs identify issues; dependencies are prerequisites. First execute WA-001–006; then dependency-ready G1 issues. A blocked issue does not prevent unrelated synthetic implementation. Do not claim production readiness until G3/G4 gates pass.

Use a short plan per issue, AI implementation and tests, human review, PR evidence and explicit blockers. Delivery dates and resource assignments are maintained privately.

WA-008 / WA-012 / WA-034 — [Hourly incremental report ranges](adr/0013-incremental-waste-ranges.md)
are implemented for offline review. Reconcile a real report and its revisions
against the hourly worksheet before source acceptance.

WA-037 — Both API builds install the same hash-pinned pip wheel in their virtual
environments before installing application packages. Update the wheel version
and SHA-256 together in `infra/api-bootstrap.txt`. Recheck both exact image
scans and dependency locks. The generic Functions staging script omits local
Python caches. The custom Functions runtime remains subject to its own hold.

WA-031 / WA-037 — [Managed host isolation](adr/0014-managed-host-isolation.md)
removes the custom Functions image option and ingestion registry grant from
the proposed template. Verify both compiled artifacts and retain the separate
custom image hold, private runtime review and repository owner controls.

WA-022 — [Synthetic investigation review](adr/0015-synthetic-investigation-review.md)
covers machine-specific sample targets, quarter-hour evidence, guided case review
and an offline stop-policy comparison. Keep actual report reconciliation,
approved mappings, thresholds and default-stop classification pending evidence and owner review.

WA-034–037 — [Fleet QA](uat/fleet-checks.md) independently reconciles hourly decisions,
quarter-hour records, state durations and case evidence. The [custom image hold](adr/0016-custom-functions-quarantine.md)
blocks polling regardless of runtime flags. Keep vendor remediation, actual exports,
private integration, default-stop eligibility and human acceptance open.

WA-014 — [Stop windows](adr/0017-stop-windows.md) apply confirmed overlap counting
to hourly and aggregate results. See [fleet checks F27–F30](uat/fleet-checks.md).

WA-034–037 — [Local acceptance](uat/fleet-checks.md) covers three synthetic profiles,
independent minute and feed controls, missing evidence and reviewer outcomes.
The security worklist includes component origin hints for manual triage. No scan
policy or deployment setting changes. Real export reconciliation, private host
validation and human UAT remain open.

WA-037 / WA-031 / WA-033 — [Standalone worker](adr/0019-standalone-worker.md).
Review the sealed Jobs image, feed isolation and SQL replay in CI. Require
representative reports, private access tests, workload measurements and
independent human security approval before considering a runtime switch.

WA-036 — [Fleet navigation](uat/fleet-checks.md) adds F31 for repeated
selections, draft isolation and phone navigation. Repeat on the selected QA
build after review.

WA-036 — [F32 and F33](uat/fleet-checks.md) cover manual evidence escalation
and browser-specific command availability. Confirm deployed behavior separately.

## Operator workspace
See [workspace review](workspace.md) and [decision 0020](adr/0020-scoped-assistant.md) for local conversational evidence, navigation and the separate WA-025 tenant validation gate.

See [evidence questions and review](assistant-accuracy.md) and [decision 0021](adr/0021-evidence-review.md) for comparisons, historical signals, local exports and synthetic troubleshooting.

WA-021, WA-024 and WA-034 — [Factory comparisons](factory-review.md) and [decision 0022](adr/0022-factory-comparisons.md) cover selection totals, conversational filters, investigation priorities and replay checks on synthetic records. Live data reconciliation remains open.

WA-024 — [Decision review](decision-review.md) and [decision 0023](adr/0023-decision-review.md) cover synthetic scenarios, objective-based triage, time comparisons, management summaries and historical report health.

WA-024, WA-015, WA-018 and WA-034 — [Production analyst review](analyst-review.md) and [decision 0024](adr/0024-production-analyst.md) cover synthetic prioritization, multi-machine scenarios, aligned evidence and action comparisons.

WA-024, WA-028, WA-035 and WA-037 — [Historical advisor review](uat/advisor.md) covers scoped daily plans, premise checks, exceptions and forecast comparisons. See [decision 0025](adr/0025-review-plans.md) and the [two-archive worker check](release/worker-review.md). Tenant integration and human acceptance remain open.

WA-024 and WA-034 — [Operator review](uat/scoped-decisions.md) covers constrained scenarios, tied follow-ups, review alerts, validated read classification and incomplete feed snapshots. [Decision 0026](adr/0026-scoped-decisions.md) records assumptions and limits. Synthetic only.

WA-026 and WA-027 — [Operator console rehearsal](uat/operator-studio.md) and [decision 0027](adr/0027-operator-studio.md) cover offline revision comparison, a synthetic training library, scoped investigation and independent follow-up checks. Production procedures, source reconciliation and operator sign-off remain open.

WA-024, WA-026 and WA-027 — [Operator reasoning](uat/operator-reasoning.md) adds synthetic early warnings, contextual handoff, optional on-device intent and speech, event reassessment, revision checks and measured outcome comparisons. [Decision 0028](adr/0028-operator-reasoning.md) records the proposed assumptions and limits.

WA-024, WA-026 and WA-027 — [Shift planner rehearsal](uat/shift-supervisor.md) covers scoped evidence ordering, multilingual shift questions, case handover, reviewed outcomes and isolated replay. [Decision 0029](adr/0029-shift-supervisor.md) records provisional shift boundaries and optional local inference. Actual reports, operator acceptance and release approval remain open.

WA-024, WA-026 and WA-027 — [Continuous investigation rehearsal](uat/investigation-loop.md) connects the rolling review, scoped technical findings, competing signals, correction history and fleet follow-up. [Decision 0030](adr/0030-investigation-loop.md) describes synthetic limits, controlled handoff and human verification.

WA-024 and WA-026 — [Adaptive review](uat/adaptive-review.md) covers compound questions, latest hourly evidence, scoped priorities and case comparisons. [Decision 0031](adr/0031-adaptive-review.md) records advisory rules and limits.

WA-024, WA-026 and WA-027 — [Agent operations rehearsal](uat/agent-operations.md) covers interrupted investigations, aligned evidence, staged library changes, advisory handovers and paired provider evaluation. [Decision 0032](adr/0032-agent-operations.md) limits the optional Azure adapter to evidence selection. Live inference, real report validation and site acceptance remain open.

WA-024, WA-026 and WA-027 — [Three-agent rehearsal](uat/operator-team.md) joins shift risk, Quality evidence, guided technical checks, feedback and synthetic report retrieval. [Decision 0033](adr/0033-operator-team.md) records training assumptions. Onsite export discovery, approved source mapping, actual provider evaluation and human acceptance remain open.

WA-024, WA-026 and WA-027 — [Shift decision rehearsal](uat/shift-decisions.md) adds automatic advisory investigations, evidence challenges, hypothesis ranking, failure follow-up and threshold scenarios. [Decision 0034](adr/0034-shift-decisions.md) records forecast assumptions and the human decision boundary. Synthetic validation only.

WA-024, WA-026 and WA-027 — [Operator practice](uat/shift-lab.md) adds visible agent states, conversation history, six interactive shift scenarios, reviewed action comparisons and a resumable local import scheduler. [Decision 0035](adr/0035-shift-lab.md) records the rehearsal and approval boundaries. Live adapters remain pending.

WA-024, WA-026 and WA-027 — [Command centre acceptance](uat/agent-command.md) connects shift alerts, scoped investigation recovery, comparable action history and independent verification. [Decision 0036](adr/0036-agent-command.md) specifies alert lifetime and synthetic routing assumptions.

WA-024, WA-026 and WA-027 — [Factory demonstration](uat/factory-demo.md) adds three guided outcomes and continuous observation over a repeating day. [Decision 0037](adr/0037-factory-demo.md) explains the isolated clock, generated evidence and simulated roles. Live integration and operational sign-off remain separate.

WA-024, WA-026 and WA-027 — [Adaptive agent investigation](uat/adaptive-agents.md) adds latest-hour evidence challenges, multi-line review, contextual questions and provisional station checks. [Decision 0038](adr/0038-adaptive-agents.md) limits memory, historical credit and operator authority to synthetic review.

WA-024, WA-026 and WA-027 — [Open shift and agent benchmarks](uat/open-shift.md) adds seeded factory incidents, reversible decisions, simulated portal downloads and outcome scoring. [Decision 0039](adr/0039-open-shift.md) defines the evidence cutoff, comparison and limits of synthetic evaluation.

WA-024, WA-026 and WA-027 — [Predictive review](uat/predictive-review.md) compares shift-end estimates, highlights uncertainty and automatically examines competing signals and simulated responses. [Decision 0040](adr/0040-predictive-review.md) defines the training partitions, advisory margin and evidence limits.

WA-024, WA-026 and WA-027 — [Operator conversation](uat/operator-conversation.md) connects guided observations, bilingual follow-up questions, visible specialist activity, prior verified examples and response checks. [Decision 0041](adr/0041-operator-conversation.md) sets the scope for memory and outcome labels.

WA-024, WA-026 and WA-027 — [Strategy lab](uat/strategy-lab.md) compares four automated policies on simultaneous, recurring, intermittent and shared synthetic defects. [Decision 0042](adr/0042-strategy-lab.md) defines the cutoff, intervention limits, outcome scoring and reserved replay set.

WA-024, WA-026 and WA-027 — [Assisted shift review](uat/azure-responses.md) adds opt-in Azure Responses planning, local evidence checks and follow-up dialogue. [Decision 0043](adr/0043-azure-responses.md) covers scope, fallback and limits. Live provider validation remains pending.

WA-024, WA-015, WA-019 and WA-030 — [Operator acceptance](uat/operator-acceptance.md) tests evidence windows, scoped case resumption and durable synthetic arrival processing. [Decision 0044](adr/0044-operator-acceptance.md) defines isolation. The [candidate register](release/operator-candidate.md) tracks review owners and outstanding decisions. No deployment or acceptance is implied.

WA-024 — [General assistant](adr/0045-general-assistant.md) supports synthetic report planning in both chat layouts. Validate provider selection separately from local calculations.

WA-024 / WA-026 — [Voice-first synthetic operator rehearsal](adr/0046-voice-equipment.md)

- WA-024 / WA-026 · [Coordinated shift review](adr/0047-coordinated-shift.md) covers synthetic investigation, verification, forecast and reporting. Real source and procedure acceptance remains separate.

WA-024 / WA-026 — [Continuous investigation](adr/0048-continuous-investigation.md)
links shift triage, scoped conversations, station rehearsals and verified outcomes.
The acceptance map separates synthetic validation from plant sign-off.

WA-026 / WA-027 — [Isolated reference review](adr/0049-isolated-reference-review.md)
adds a private, named development workflow and evidence matrix. Operational
publication stays blocked pending source reconciliation and site review.

WA-034 · [Scheduled intake rehearsal](adr/0050-scheduled-report-rehearsal.md)
connects the synthetic browser download, workbook checks, source recovery,
history and agent follow-up. Live export controls, mappings, identity, operational
clocks and independent business reconciliation remain subject to site review.

WA-014 / WA-034 · [Stop and quality alerts](adr/0051-operational-alerts.md)
adds synthetic specialist notifications, reviewed samples, two-window
verification, quarter-hour rehearsal and illustrative equipment selection.
Site mapping, final thresholds, equipment geometry and live acceptance remain open.

### WA-027 / WA-026 · Equipment review

[ADR 0052](adr/0052-equipment-views.md) adds optional diagram navigation, draft station review and a reference handoff. Physical station positions and operating limits require site validation. Synthetic [desktop](uat/equipment-views.jpg) and [mobile](uat/equipment-views-mobile.jpg) evidence uses the disposable fixture.

### WA-024 / WA-026 / WA-027 · Unified investigation

[ADR 0053](adr/0053-unified-investigation.md) covers a single operator conversation,
on-demand projections and automatic training checks with independent verification.
Actual operational feeds and forecast calibration remain outside synthetic acceptance.

### WA-024 / WA-026 / WA-027 · Operator command center

[ADR 0054](adr/0054-operator-command-center.md) defines the 24 synthetic checks.
[Home](uat/command-home.jpg), [forecast](uat/command-cycle.jpg),
[guided check](uat/command-guide.jpg) and [phone](uat/command-mobile.jpg)
use invented data and geometry. Operational calibration remains separate.

### WA-024 · Direct operator startup

The [operator command center](adr/0054-operator-command-center.md) keeps one
[loading view](uat/startup.jpg) through access checks, workspace selection and
report loading. Verified workspaces still require sign-in. The operator can
retry failed reads or open the full workspace explicitly from All tools.

### WA-024 · Continuous operator monitoring

[Decision and boundaries](adr/0055-continuous-shift-watch.md) cover automatic
handover, [alerts across views](uat/shift-monitor.jpg), suggested channels,
provisional equipment areas and two-window recovery. [Idle Home](uat/shift-auto.jpg)
uses invented lines. Site mapping, thresholds and input validation remain open.

[Investigation resume and narration](adr/0057-investigation-resume.md) covers
returning to a selected defect, choosing between saved checks and switching
agents after local playback ends.

[Floor briefing and guided checks](adr/0059-floor-briefing.md) covers the
weighted floor forecast, operator-controlled handoffs, component standards
and the history of unresolved corrections. The walkthrough uses synthetic
reports and illustrative locations.

[Guided component locations](adr/0060-inspection-overlay.md) add a private
per-view overlay, scoped aliases and one active region for each guided check.
Location review stays separate from procedure approval and report ingestion.
