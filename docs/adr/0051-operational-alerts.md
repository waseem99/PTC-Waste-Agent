# 0051 · Stop and quality alerts in the synthetic workspace

WA-014, WA-034 · Development only

## Decision

Reuse effective-dated targets and the case transaction. The manager sets two
limits per equipment and metric. A measurement strictly above the higher limit
is critical, above the lower limit is a warning, and exactly at the lower limit
is within target. Compare unrounded ratios. Values in the rehearsal are examples.
No shared targets are published by opening the rehearsal.

| Metric | Evidence | Review |
| --- | --- | --- |
| stop_count | Continuous unplanned episodes overlapping a fully covered interval | Forge checks state transitions, boundary overlap and stop classification |
| quality_defect_percent | 100 × distinct affected units / inspected units in the same window | Sentinel checks sample size, category overlap and inspection evidence |

A cross-boundary interruption counts in each touched interval and once across
the combined interval. Exclude planned stops. Never sum interval counts for
the combined total. Missing coverage, future windows and stale facts are held.
The training workbook assumes mutually exclusive categories. In the shared
synthetic store, require a manager-reviewed sample tied to the exact source
revisions and window. A changed source requires fresh review. Compliance and
defect occurrences alone cannot establish the rate.

One case per machine, metric and interval. Retries reuse its identity. The first
breach records a specialist alert. Checks are deterministic. Suggestions
are hypotheses and never authorize machine adjustment. Verification uses the
first two contiguous evaluated windows from the recorded action time, with the
same duration and target version. Require active evidence and improvement
within the warning limit in both. Missing evidence prevents a decision.
Failed checks return the reviewed case to investigation. An independent human
decides closure. Preserve both evaluation IDs in the verification audit.

## Integration boundary

GET /api/v1/studio/intake accepts machine, scenario, minutes (15 or 60),
quality_warning, quality_critical, stop_warning and stop_critical. It returns
generated measurements and checks for the selected machine. The inbox is
ephemeral. No message goes to external recipients or a model. The independent
hourly trend compares improvement and does not clear a specialist alert.
No collector schedule changes or live worker activation.

The optional 3D view uses local illustrative solids with indexed station anchors.
Selection is shared with the existing schematic and practice readings. Replace
geometry only after reviewing the asset format, station identifiers, units,
orientation and reading references. Keep real geometry outside public source.

## Migration and rollback

Schema remains 0008. Critical limits and reviewed samples use configuration
versions. Verification stays in case reviews and the audit because the legacy
verification table references waste reports. Roll back the dev image with
the same database if no new targets were published. Otherwise retain a backup
and isolate the new target records from older evaluators before using them.
Do not delete evidence or enable private collection.
