# Four-machine synthetic QA

Use the [user guide](../handover/user-guide.md) and record the exact tested commit, profile, tester, UTC window and evidence. Keep results in the private QA workspace. Leave credentials and customer records out of screenshots. Every case starts untested on each new build. Mark unavailable profiles blocked, never passed. Capture the reproduction steps, expected and actual behavior, severity, owner and retest result for every failure.

Start on a fresh synthetic fleet, history off, 1 January 2020 from 00:00 to 16:00 UTC. Machine numbers match the suffix of each internal DEMO ID. Use the approved local connection only. First run the checks that require unchanged cases. For interactive checks use a separate disposable write-enabled instance. Synthetic roles simulate the workflow. Authentication needs separate private verification.

| ID | Area | Priority | Steps | Expected result |
| --- | --- | --- | --- | --- |
| F01 | Setup | P0 | Compare the reported commit with the manifest. Open the dashboard through the approved connection. | Exact build matches. Synthetic banner is visible. Health is OK. No public link or live feeds. |
| F02 | Setup | P0 | Check all four machine buttons and the equipment selector on the fresh fleet. | Four matching IDs and names. Each initial window has 16 reports, 64 quality slots and one unplanned event. |
| F03 | Metrics | P0 | Choose machine 1 and record production, waste, rate, breach count and MTBF. | 1,500 produced, 70 waste, 4.67%, 6 breaches above 5%, 15.83 h MTBF. |
| F04 | Metrics | P0 | Repeat for machine 2. Compare hourly decisions with the overall rate. | 1,800 produced, 54 waste, 3.00%, 6 breaches above 3%, 15.50 h MTBF. |
| F05 | Metrics | P0 | Repeat for machine 3. Check the latest breach start time. | 2,000 produced, 110 waste, 5.50%, 14 breaches above 5%, 15.25 h MTBF. Latest starts at 13:00 UTC. |
| F06 | Metrics | P0 | Repeat for machine 4. Compare hourly decisions with the overall rate. | 2,400 produced, 60 waste, 2.50%, 12 breaches above 2.5%, 15.00 h MTBF. |
| F07 | Metrics | P1 | Select machine 1 from 05:00 to 06:00 and then 06:00 to 07:00. | Each window holds one report. Waste falls from 5 of 94 to 4 of 94. Only the first exceeds 5%. |
| F08 | Metrics | P1 | Restore the full machine 1 window and inspect Pareto and quality totals. | Waste tags A/B are 50 and 20. The first share is 71.43%. Independent quality counts are 64 and 63. |
| F09 | Metrics | P1 | Page forward and back through machine 4 quality records. | First hour shows A 4, B 5, A 6 and B 4. Next starts at 01:00 UTC. Earlier restores the first hour. |
| F10 | Metrics | P0 | Extend the full window to 16:15 UTC. Inspect the final quality slot and overall rate. | Last slot unavailable. Incomplete window has no complete waste rate. No missing observation is converted to zero. |
| F11 | Metrics | P1 | Select machine 1 from 00:00 to 01:00 UTC. Inspect MTBF and inspection compliance. | No stop in the hour. MTBF unavailable. Without a verified schedule inspection compliance is unavailable. |
| F12 | Interface | P1 | Enter equal start and end times, then reverse them. Correct the range. | Invalid windows are rejected. A valid selection clears the error and refreshes the results. |
| F13 | Interface | P0 | Switch quickly from 3 to 1 to 4. Inspect cards, records and case links after the last request completes. | Only machine 4 values and cases remain. No stale information from the previous selection. |
| F14 | Interface | P1 | At 390 px width select each machine, page through records and open a breach. Use keyboard navigation on desktop. | Controls and evidence are reachable, labels are readable and the page fits the viewport. |
| F15 | Read-only | P0 | In the read-only profile open an unassigned case and inspect its available actions. | Evidence is visible. No scan, assignment, guidance commands or approval changes are available. |
| F16 | Interactive | P0 | On the write-enabled fleet run the manager scan twice per machine before editing cases. | Counts stay at 6, 6, 14 and 12. There are 38 cases. Repeated scans create no duplicates. |
| F17 | Interactive | P0 | On machine 1 open the latest breach, assign as manager, start as operator and select D-A. Review evidence and confirm an observation. | The 05:00 case is assigned to the selected owner. Guidance records answers and suggests a documentation step. |
| F18 | Interactive | P0 | Copy the recommendation, record an action and submit for review. Check the operator controls. | Case awaits verification. Operator cannot approve their own work. |
| F19 | Interactive | P0 | Switch to reviewer, inspect the first eligible report, add a note and approve the machine 1 case. | The next report is 4 of 94. Closure requires a passing result and reviewer action. The closed case persists after refresh. |
| F20 | Interactive | P0 | Repeat F17–F19 for the latest breach on machines 2, 3 and 4. Alternate D-A and D-B. | Latest starts at 05:00, 13:00 and 11:00 respectively. Each next hour passes. Each machine retains its own history. |
| F21 | Interactive | P0 | On machine 1 repeat the action and review flow for the 00:00 breach. Select its first comparable report. | The 01:00 report is still over limit. The case cannot close successfully and returns to investigation. |
| F22 | Interactive | P1 | On another open case start guidance, select a defect and choose Unsure. | Human assistance is requested. No machine setting or product decision is made. |
| F23 | Interactive | P1 | On a separate open case choose Not yet when evidence review is requested. | Missing evidence is requested. No unverified technical fix is suggested. |
| F24 | Interactive | P1 | Filter for closed cases on each machine and reopen details after a page refresh. | Prior closure, evidence and action notes remain linked to the correct case. |
| F25 | Analytics | P1 | Check predictive analytics using the short fleet history. | The dashboard withholds unsupported forecasts. No projection is presented as a measured result. |
| F26 | History | P1 | On the separate history profile select the five-month example and 14-day forecast. | 152 daily points and a 14-day projection appear. This profile uses its own data and is optional for fleet testing. |
| F27 | Stops | P0 | Machine 1, 1 Jan 2020, 10:00–12:00 UTC. Apply filters and inspect both hourly rows under Unplanned stops. | The 10:55–11:05 stop appears once in each hour. Each row has 5 min down, 55 min up and 0.92 h MTBF. |
| F28 | Stops | P0 | In the same two-hour view compare Selected period with both hourly rows. | One distinct stop overall, 10 min down, 110 min up and 1.83 h MTBF. |
| F29 | Stops | P0 | Filter machine 1 to 11:00–12:00 UTC alone, then 10:00–11:00 alone. | Each selection shows one stop, 5 min down, 55 min up and 0.92 h MTBF, including the hour that begins during the stop. |
| F30 | Stops | P1 | On machine 1 check 10:00–10:55, 11:05–12:00 and 10:55–11:05 UTC. Restore 00:00–16:00. | First two selections each show zero stops and zero downtime. Third shows one stop, 10 min down and zero uptime. MTBF is unavailable in all three. Full range shows one stop and 15.83 h MTBF. |
| F31 | Navigation | P1 | At phone width open the latest breach for machine 3. In interactive mode type a note. Reopen the same case with Enter, return to the queue and select machine 3 again. Reopen from Overview. Switch persona or case. | The detail heading receives focus in view. Back to case queue returns focus to the list heading. All 14 cases remain available. The note survives reselection and clears on a different case or persona. Read-only mode has no edit controls. |
| F32 | Manual review | P1 | Create a manual case. Switch to an unassigned operator, then assign as manager. Start as operator. Enter a note, then a time, record the action and submit for review. Switch to reviewer. | Unassigned operators cannot escalate. A manual action needs a time. When no comparable report exists, approval and rejection remain disabled. A note allows human escalation. |
| F33 | Access mode | P1 | Compare the same disposable write-enabled fixture at the approved local address and a separate loopback test port outside the command list. | Both can read KPIs. The second page explains read-only access. Scan, manual case, agent write and administration mutation controls are absent. Commands outside permitted origins still return 403. |

For reproduction run the read-only fleet check with `python -m release.check_fleet` against the disposable local instance. The fixture uses total production inclusive of waste. The partial-waste adapter separately divides partial by good plus partial. See `tests/test_interval_feed_review.py` for equivalent incremental ranges and the cross-hour stop example. Check `tests/test_mixed_feed_review.py` for corrections and missing batches. Repeat the write-enabled exercise on a fresh volume before comparing case counts.

## Repeatable local checks

After installing development dependencies and Chromium, run
`bash qa/run_fleet_acceptance.sh` from the checkout with port 8000 free.
The script creates separate disposable read-only, interactive and history databases.
F01 requires the actual deployment manifest and tunnel check from the operator.
Locally, compare the signed-off build reference with the verified bundle and check
synthetic mode. The browser suite covers the local portion of F01, F02–F25 and
F27–F32. The history suite covers F26 and simulates F33 by restricting the workspace response. Confirm the actual access path separately. Write-only scenarios run on the interactive
profile. Capture screenshots privately. Manual visual review and deployed UAT
remain separate.

Run `python -m pytest -q tests/test_fleet_reconciliation.py tests/test_feed_reconciliation.py tests/test_agents.py`
for independent calculation, replay and agent safeguards. See
[offline reconciliation](offline-reconciliation.md) for source handover.
