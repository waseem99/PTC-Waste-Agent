# Private reconciliation and UAT pack

Copy these header-only CSVs to the approved private client workspace. Never populate or upload customer files, names, operational values, evidence or approval records to this repository. Layouts are proposed **reconciliation worksheets**, not confirmed source formats or import contracts.

| File | What to record |
|---|---|
| source-contract.csv | One row per source/field: actual header, format, granularity, unit, boundary, timezone, revision key, missing/zero behavior and approval. |
| waste-hourly.csv | One row per equipment/hour. Verify both boundaries, revision and incremental counts. Compare partial / (good + partial) with the system rate. |
| quality-15min.csv | One row per equipment/15-minute interval/selected defect code; distinguish delivered zero, missing and not applicable. |
| machine-states-mtbf.csv | One row per equipment/review window; independent uptime and UPDT stop count and MTBF (same units). |
| defect-action-scope.csv | Selected codes, applicability, version and approval status. Sample library rows are not approved actions. |
| uat-results.csv | One row per test; exact candidate, expected/actual, evidence, defect and retest/sign-off. |

1. Obtain actual source exports and an independently prepared reference set from the source owners. Confirm mappings and timestamp conventions before running real ingestion; no guessed transformation.
2. For QA, compare at the original grain and aggregate by equipment/day/shift only after approved rules; use weighted waste (sum waste/sum input), not average percentages. Missing denominator or no UPDT stops = N/A, not zero. Confirm tolerance, rounding, UPDT event identity and shift boundaries with SME.
3. Check file counts, row counts, accepted/rejected/duplicate/revised rows, interval completeness and source totals. Verify revisions do not double count and both streams have independent freshness. Record rejected rows and differences rather than forcing a match.
4. Reconcile the initial demonstration equipment only; expansion requires approved mappings and the same verification for every added machine. Use only the selected defect-code list. Test unknown, out-of-scope, unapproved and withdrawn procedure cases.
5. Complete the [pre-UAT tests](../pre-uat-plan.md) and UAT results sheet. QA, business and IT review privately. No unresolved P0/P1 or missing required approval at release. None of these templates authorizes import or deployment.
