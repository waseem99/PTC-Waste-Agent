# 0056. Follow one report window through the operator conversation

Status — proposed for synthetic review. Refs #24, #26. Replaces the automatic
jump to Technical in ADR 0055 for waste alerts.

## Decision

Use the selected machine and the actual observed part of a shift or day.
Opening Status shows the same observations, cutoff and scenarios as the
forecast. The stops tile explicitly remains a shift count. An unattended waste
alert or Diagnose opens Quality first. Inspection spikes keep their separate
inspection path. A captioned explanation may finish with a suggested technical
inspection when there is a unique, fully qualified route. Pausing or disabling
speech leaves manual navigation available. Opening a suggestion never starts a
case. The operator must confirm the observed defect.

## Evidence

GET /api/v1/studio/diagnosis accepts equipment_id, start and end in the existing
synthetic SQLite dashboard. Read the selected reports in one snapshot for
at most 24 hours. Reconcile active source IDs, totals, tag coverage and versions.
Return a hold for inconsistent evidence. For each tag divide its summed counts
by production and separately calculate share of total rejects. Compare only
a defect_tag_percent target covering the whole window. Rank by unrounded
excess then quantity. Equality is within target. Missing targets and unresolved
ties prevent automatic routing. Repeated actions never add to counts.

Only an exact replay of the sample counts with no tag policy can display the
two illustrative training thresholds. A private training build may specify
VITE_PRACTICE_PAIR as a revision prefix and two row IDs separated by colons.
Both rows must be scoped to the machine and the same family on distinct
channels. Display this as a practice link and discard it on revision mismatch.
The setting is public to the client bundle. Do not include credentials or
library content. Without it, use an unambiguous exact match or ask the operator.
No production alias, module crosswalk or target is inferred.

## Technical review

Use the existing versioned review service for actions. Show a full view with
distinct transformation points before the active check. A dashed area requires
location confirmation. A numeric entry can prefill a draft, never submit it.
A corrective step needs a fresh check against the same limits before completion
in the guided UI. The original local check was extended by [ADR 0058](0058-corrective-action-verification.md)
to save and validate the second observation in the review service. The existing evidence engine and independent review still govern
verification and recurrence. Keep drafts in memory scoped by case, revision,
row and field. Do not transfer drafts between lines or send them to a model.

## Validation and rollback

Run tests/test_operator_diagnosis.py and qa/run_equipment_views.sh with the
disposable fixtures, then exercise the intake drill and the worker. The work
does not require a migration or change the report ingestion, schedules,
reference service or worker. Revert the web image to remove this view and
read-only route. Keep the existing volumes and service boundaries. Real use
requires validated denominators, per-tag policies, mappings and procedures.
