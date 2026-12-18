# Synthetic waste intelligence and case lifecycle (WA-012, 013, 015)

Status: proposed for human review. All business rules below are synthetic assumptions, not approved production KPI or defect definitions.

## KPI definition
Use active source heads only and half-open UTC windows. Require complete, nonoverlapping contiguous report coverage for one equipment ID. No partial-report proration, schedule inference or averaging percentages. Display included totals separately when coverage incomplete; rates unavailable. Synthetic overall rate = 100 × sum(waste) / sum(production). Zero denominator means unavailable; counts exceeding production invalidate overall rate. Per-report reported rates are preserved and differences shown. If one zero-production/zero-waste row exists, aggregate may still be defined, but automated evaluation is suppressed. Pareto = defect tag count / total tag counts, cumulative share and tag count per total production. Tags can overlap, so Pareto is not a share of unique rejected units. Tag/overall waste mismatch is reported, never silently reconciled. Missing tag sheet prevents Pareto; absent individual defect in a report is unknown for target evaluation rather than assumed zero. All comparison uses exact count ratios; displayed rates rounded to six decimals.

## Target and evaluation
Targets scoped to equipment + metric + optional defect ID. Manager publishes a strictly later version with nonoverlapping effective dates; open predecessor ends at successor start. Threshold percentage points 0–100. An evaluation window must fit within one version, never straddle two. An explicit clock and maximum age are mandatory; future, stale, incomplete, latest rejected source, invalid counts, missing defect and zero denominator suppress alerts. Synthetic severity: warning above threshold, high at least five percentage points above; equality is within target. No tenant rule or default threshold is presumed. An evaluation stores aggregate counts, active report/source IDs, version, timestamp and reason. Exact replay is deduped; automatic case identity is equipment/metric/defect/window, independent of source or target revision. Corrections append evidence and do not auto-close or reset an investigation. Recurrence links to the latest prior nonoverlapping case. Historical report snapshots remain traceable.

## Case service
Manual cases have caller-scoped idempotency keys. Local synthetic principal has actor, role and equipment scope. Manager assigns owner; operator owner starts and records an action, submits for review. Independent reviewer supplies a review note and evidence reference; approval closes, rejection returns to investigation. Escalation requires reason; manager resumes. Every command checks expected row version and idempotency; same command returns stored result, conflicting reuse rejected. Commands and audit commit atomically. Evidence references in review are synthetic attestations, not validated actual post-action measurements; WA-019/030 will implement real evidence validation and WA-032 real identity. No public mutation endpoints, agent control, automatic closure or machine control.

## Local invocation
After migrations and synthetic seed:
```sh
python -m backend.intelligence --equipment DEMO-01 kpis --start 2020-01-01T00:00:00Z --end 2020-01-01T16:00:00Z
python -m backend.intelligence --equipment DEMO-01 publish-target --metric waste_percent --threshold 3 --from 2020-01-01T00:00:00Z
python -m backend.intelligence --equipment DEMO-01 scan --as-of 2020-01-01T16:00:00Z --max-age-hours 24
```
The scan generates cases automatically for breached active report windows when invoked; scheduling and production-trigger integration deferred. An explicit multi-report window can be evaluated instead. Do not mix overlapping evaluation windows for operational alerting until the window policy is agreed. No real tenant access, Azure SQL validation or production auth. Populated 0003 history requires backup/restore instead of destructive downgrade.

P1 data freshness: shared KPI reads, trends and Copilot `ReadWasteEvidence` now explicitly mark `latest_source_rejected` and suppress aggregate rate/Pareto and affected computed per-report rates while preserving last accepted counts, reported rates and lineage. Coverage/validity flags are physical report characteristics, not freshness; warning takes precedence. Target evaluation retains its prior fail-closed behavior.
