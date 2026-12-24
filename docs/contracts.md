# Generic data and API contracts

Source adapters normalize observation records, periodic waste reports and machine state intervals. Confirm field mappings, source identity, time zone, report grain, replacement policy and business formulas with authorized source owners before live integration.

Preserve source ID, version/hash, ingestion run, parser version and validation status. Quarantine invalid records; retain last valid state. Use transactional replacement and duplicate-safe imports.

Proposed entities: equipment and defect masters, mappings, schedules, source versions and runs, observation facts, waste reports and tags, machine state intervals, target versions, metric snapshots, investigations, evidence, procedure versions/steps, responses, corrective actions, reviews and audit events.

Metrics: do not duplicate production denominators across defect tags; preserve reported versus computed rates; use weighted aggregation where denominators differ; represent insufficient data as unavailable. MTBF requires approved qualifying failure and operating-time rules. Do not infer a schedule or failure state. Effective-dated targets evaluate complete windows and produce stable dedupe keys.

Versioned REST API /api/v1:
- GET kpis, trends, pareto, mtbf, forecasts, data-status
- GET cases and cases/{id}; POST cases
- GET actions/search (approved procedures only)
- POST cases/{id}/responses, actions, review
- GET/POST/PATCH admin/targets, defects, mappings, procedures

Require role and equipment scope, pagination, structured errors and audit. All writes enforce state and idempotency. Case flow: open → investigating → action recorded → awaiting verification → closed or escalated; failed validation returns to investigation.

Forecasting: chronological split, simple regression or rolling baseline, suppress stale/sparse data. With-action scenarios require explicit assumptions or observed evidence, not causal guarantees. Observed versus projected data distinctly labeled.

G1: [synthetic ingestion, source pointers and diagnostics](ingestion.md). Current facts must join source_heads; historical revisions remain for evidence.

G1: [waste KPI, effective targets and case commands](intelligence.md). All rules remain synthetic until business approval.

G1: [simulated agent topics, decision-tree workflow and tool contracts](agents.md).

## Stop counts and MTBF v2

Synthetic quality retains machine.failure_events as the distinct overlapping
episode count. machine.stop_windows includes rule, overall and hours. Each
summary reports coverage_complete, stops, running_seconds, planned_stop_seconds,
unplanned_stop_seconds, left_unplanned and mtbf_hours. UTC hours have start and
exclusive end timestamps clipped to the selection. For ranges over 24 hours
hours is empty. Incomplete coverage yields null measures. See [ADR 0017](adr/0017-stop-windows.md).
Only human partial-scope review receives the equivalent stop_windows with
source_ids plus provisional daily and shift values. Official native MTBF stays null.

### Synthetic action comparisons

The scoped action outcomes response includes a boolean `baseline_source_current` alongside `post_source_current`. Only compare a reviewed action when the service marks both sources current and the two windows comparable. Historical rows retain their original measurements for audit. A missing flag is unknown. Recurrences count linked cases separately and do not prove an action failed.
