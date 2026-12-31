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

| ID | Production | Waste | Weighted rate | Synthetic MTBF (hours) | Sample hourly limit | Hours above limit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DEMO-01 | 1500 | 70 | 4.67% | 15.83 | 5% | 6 |
| DEMO-02 | 1800 | 54 | 3.00% | 15.50 | 3% | 6 |
| DEMO-03 | 2000 | 110 | 5.50% | 15.25 | 5% | 14 |
| DEMO-04 | 2400 | 60 | 2.50% | 15.00 | 2.5% | 12 |

The hourly comparison uses each report's unrounded ratio. The weighted rate covers the whole selected period. The invented quality counts are independent of reported waste. Each machine has its own two synthetic guidance records. No live input, operating instruction or approval is implied.

1. In **Overview**, use **Later** and **Earlier** to inspect the four quarter-hour records for each hour. Missing observations display as unavailable. Use aligned UTC ranges of up to one day for this detail.
2. Select **Review latest breach** to check the case window, recorded rate and sample limit. The default profile is read-only. On a fresh volume there are 38 open cases across four machines.
3. For an interactive rehearsal only, use an isolated disposable synthetic instance with `DEMO_HISTORY_ENABLED=0` and `DEMO_WRITE_ENABLED=1`. Keep it on loopback and use the approved tunnel with local origin `http://127.0.0.1:8000`. The persona selector simulates roles and provides no real authentication.
4. As Manager assign the latest breach. Switch to Operator, start the case, choose **Start agent guidance**, select D-A or D-B and follow the evidence prompts. Copy the recommendation, record the action and submit for review. As Reviewer inspect the first eligible later report, add a note and approve only if the evidence supports closure. Earlier breaches can have a failing next report. Each role change in this exercise is simulated.
5. Repeat per machine. A restart preserves recorded decisions. For a fresh exercise use a fresh disposable volume.

The optional legacy history exercise (`DEMO_HISTORY_ENABLED=1`, including development Compose) keeps the two original DEMO-01 reports and the DEMO-02 Jan–May history alongside DEMO-03/04. Use a separate volume for each profile. Preserve the old image and its volume together for rollback. No schema change or data migration.

## Check a stop across hours

Use a fresh synthetic fleet with history off. On machine 1 select 1 January 2020,
10:00–12:00 UTC and apply filters. In Unplanned stops compare the selected period
with both hours. A single 10:55–11:05 stop takes five minutes from each hour.
The combined row shows one stop, ten minutes down, 110 minutes up and 1.83 h
MTBF. The hourly rows each show one stop and 0.92 h MTBF. For longer selections
choose up to 24 hours to inspect individual hours.

## Reviewing synthetic investigations

The interval panel shows which four records are visible. An incomplete machine
window leaves totals unavailable. Check the individual covered hours before
drawing conclusions. A request to collect evidence is a prompt to obtain the
report. Only a supported documentation step offers copying to the action note.
A reviewer can request approval, but a failed measurement returns the case to
investigation. In the updated synthetic view, check the outcome and reviewer
note under Audit history. Use invented notes only.
