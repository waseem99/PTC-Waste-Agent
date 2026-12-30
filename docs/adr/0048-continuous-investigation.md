# 0048 · Continuous investigation and evidence review

WA-024 / WA-026 · Proposed for synthetic use

An operator can review one case while a higher-priority one is waiting. Previously the
answer to an effectiveness question could silently use the first task. The shift summary
and selected case now have separate roles. The service remains authoritative for cases,
action history and outcomes. The browser owns temporary rehearsal notes only.

## Acceptance map

| Item | Observable result |
|---|---|
| A1 | Select a later case, return Home, ask about effectiveness and reload. The same case remains selected in this tab for this role and machine. Ambiguous, missing or conflicting references require selection. |
| A2 | Shift evidence activates waste triage, quality checks and technical review. A separate alert surfaces higher-priority work without changing the selection. |
| A3 | Show sampled rate vs training target, latest vs previous full hour, direction, percentage-point change and up to three rolling hours. Withhold trends on missing or inconsistent intervals. |
| A4 | Require a baseline and two distinct comparable follow-ups with improved waste and defects plus recorded independent closure for a verified badge. Replay recurrence to reopen review. |
| A5 | Flag overdue, deteriorating or recurring cases for supervisor investigation. On follow-up offer a different eligible inspection in the same scope or hold. |
| A6 | Use up to six previous subjects, approved concepts and evidence flags for a constrained Azure handoff. Reject stale scope before and after planning. An unavailable model leaves local evidence usable. |
| B1 | Hear team speaks successive findings on request with active speaker and connected agent cues. Stop playback or continue by text. |
| B2 | Each agent exposes its own evidence. The shared answer identifies the handoff and next corroborating check. |
| B3 | Select a station on the schematic for its illustrated reference, sample reading and labelled result. |
| B4 | Walk through Standard, Non-standard, Adjustment required, Completed or Unable to verify. Completion waits for evidence. Unknown readings escalate. |
| B5 | Rebuild the component heat map from recorded cases, show priority and counts, and open a case. Keep station practice visually distinct from recorded outcomes. |
| B6 | Use the same home surface for voice, text, line selection and next action. Preserve typed fallback and reduced motion. |
| C1 | Show the eight-hour scenario vs target on Home when aligned history is available. |
| C2 | On evidence refresh, recompute the scenario and retire stale answers. Fetch a moving history window without changing the report filter. |
| C3 | Compare unresolved and proposed projections with observed rates for the selected action. Missing reports leave recovery pending. |
| C4 | Inspect the report and CSV for family, possible cause, proposed check, recorded action, effect and verification status. |
| C5 | Inspect the chronological UTC state timeline with durations. One interruption spanning two hours stays one event overall and counts in each affected hour. |
| C6 | Rank checks using prior independent outcomes matched to equipment, edition, family, channel, sample and action before the cutoff. When available use the mean relative reduction across those successes, weighting both follow-ups within each case by production. This is conditional on success, not a probability of success. |

## Review and limits

Exercise the browser suites in continuous, coordinator, voiceHome and inquiry, and the API
tests in test_coordinated_review and test_operator_conversation. See the
[synthetic desktop and mobile views](../uat/continuous-review.jpg).

A browser role is simulated. Practice readings and excluded causes survive navigation
and refresh in the same tab when storage is available. They are never approval records.
A change of shift, edition or route identity invalidates that practice context.
No new schema, background execution, machine control, release action or automatic approval.
Revert the UI and API together if required. Earlier clients can omit detailed intervals.
Validate real reports, sample denominators, targets, equipment references, procedures
and identity controls separately before operational use.
