# 0023 · Evidence-based decision review

## Decision

Extend [0022](0022-factory-comparisons.md) for synthetic profiles. Keep calculations in shared, read-only TypeScript functions over scoped API records. The service still owns source revisions, KPI definitions and each hourly target decision. No separate model decides values, causes, corrective actions or access.

- Compare raw incremental counts to the service totals and require aligned, complete intervals before projecting waste or comparing periods. A selected reduction changes only the specified waste numerator. Keep the production denominator fixed. The whole-unit goal uses integer basis points and floors the allowed count. A scenario may show fractional unit equivalents.
- Count the longest uninterrupted sequence of recorded hourly breaches. Require a complete page of unique hours, measured targets and comparable reports. A missing, suppressed or truncated series has no streak result. Use the earliest run for an equal length. Each hourly decision uses the then-applicable target.
- Threshold pairs use only machines with both measures known, including OR. Show the excluded count and keep an empty scope empty. Require human choice between competing objectives. Rank measured burden with all co-leaders. The ranking never determines root cause or authorizes actions.
- Measure missing report time over the applied UTC interval. Check report and source identities plus both endpoints before using revision metadata. A missing analytics response leaves revisions unknown. Synthetic import timestamps cannot demonstrate production freshness or SLA compliance.

## Consequences

Scope and inputs are local to the review. Refresh the view after source changes. Separate reads do not guarantee a single transactional snapshot. Unknown units, live report mappings and real data validation remain outside this decision. No schema, access, infrastructure or workflow changes. Reverting this application revision restores the preceding view.
