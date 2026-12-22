# Operator and reviewer guide
Use only the approved workspace and your own account. Synthetic demo is for familiarization, not operating decisions. Never share credentials or select another role in a real workspace.

1. Sign in with Microsoft in verified mode. Confirm your permitted equipment and role. Select equipment and UTC reporting window; check source freshness/revision before using KPIs.
2. Overview shows weighted waste, defects, quality/MTBF and report reconciliation. Missing values are N/A, not zero. Tags can overlap; Pareto is tag-count share. Check lineage rather than treating percentages as unique rejected units.
3. Open Investigations. Manager assigns an authorized owner; assigned operator starts the case. Read persisted breach evidence and target version. Manual cases do not imply a threshold breach.
4. Start agent guidance. Select only the observed defect when requested. Answer the approved structured questions; unknown, stale or withdrawn evidence requires human assistance. Record observations, not invented causes. No agent may change equipment or release product.
5. Record a corrective action and its effective UTC time; submit for independent verification. Select the eligible comparable post-action report. Reviewer must be independent; failing measurement returns case to investigation. Missing evidence requires escalation. Closure is a human review outcome, not proof of causal improvement.
6. Predictive analytics: choose 7/14/30-day horizon, defect and assumed reduction. Compare rolling baseline errors and empirical error envelope. With-action scenario is illustrative, not an operational recommendation. Check report provenance and before/after evidence.
7. Report access issues, stale data, incorrect figures or unsafe guidance to the designated support/SME owner. Do not bypass permissions, rerun unknown actions or improvise procedures. Sign out after use.

## Four-machine synthetic exercise

Start the packaged image on an empty, dedicated SQLite volume with the default synthetic settings (history and writes off). Select any machine using its button or the Equipment list. Each change resets the UTC range to that machine’s full window. The optional synthetic display prefix (for example `DEMO_MACHINE_PREFIX=LINE`) affects names only. Use 1–12 uppercase letters, digits or hyphens starting with a letter. Keep internal labels outside Git.

For 1 January 2020, 00:00–16:00 UTC, expect 16 hourly reports and 64 quarter-hour observations per machine. Check the same-run `four-machines.json` receipt in the synthetic bundle.

| ID | Production | Waste | Weighted rate | Synthetic MTBF (hours) |
| --- | ---: | ---: | ---: | ---: |
| DEMO-01 | 1500 | 70 | 4.67% | 15.75 |
| DEMO-02 | 1800 | 54 | 3.00% | 15.50 |
| DEMO-03 | 2000 | 110 | 5.50% | 15.25 |
| DEMO-04 | 2400 | 60 | 2.50% | 15.00 |

These are invented increments. Observation counts are independent of waste totals. The sample procedure library stays scoped to DEMO-01. No live input, approval or operating instructions are implied.

The optional legacy history exercise (`DEMO_HISTORY_ENABLED=1`, including development Compose) keeps the two original DEMO-01 reports and the DEMO-02 Jan–May history alongside DEMO-03/04. Use a separate volume for each profile. Preserve the old image and its volume together for rollback. No schema change or data migration.
