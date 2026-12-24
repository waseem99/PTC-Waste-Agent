# 0022 · Synthetic factory comparisons

## Decision

Extend [0021](0021-evidence-review.md) using the existing scoped readers. Keep source validation, report revision selection, machine-state coverage and continuous stop detection in the Python service. Add the longest clipped unplanned episode in seconds to the existing summary. Merge adjacent unplanned spans and return no duration when history is incomplete or no episode exists.

For synthetic review, combine comparable API counts once per selected machine and measure. Divide total waste by total production, avoiding an average of percentages. Omit a combined result if evidence is missing, rejected, incompatible or has no denominator. Retain unavailable rows in ordinary comparisons. A threshold result explicitly counts measured machines and discloses unavailable ones. An empty match remains empty. Use the same readers, presentation and ordering in the assistant and factory view. Filters are read-only.

Use deterministic intent parsing before optional browser classification. Only the configured inventory can supply machine IDs. Preserve group and metric context locally for follow-ups. A ranking cannot authorize a draft. Existing role, confirmation, version, audit and review controls still apply. Keep the factory view outside restricted profiles. No new API routes, database migration, privileges, external inference or cloud resources.

## Consequences

This is a synthetic management preview. Multiple reads are scoped individually and do not constitute a cross-machine transactional snapshot. A live deployment requires verified source units, aligned reporting boundaries and a consistent snapshot contract. Revert the application revision to restore the preceding view. No persisted schema or report changes are required.
