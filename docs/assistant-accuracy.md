# Evidence questions and operator review

WA-021 and WA-024 extend the synthetic [operator workspace](workspace.md). The implementation plan starts with four reproducible routing errors, then separates the comparison axis, metric, population and order, shares calculations with Machines, and tests the resulting workflow against both synthetic profiles.

## Acceptance checks

Use a fresh synthetic fleet, history disabled, and the original full UTC window on 1 January 2020. Use equipment codes or the configured display names.

| Prompt | Expected evidence |
| --- | --- |
| Which machine has the most stops? | All four tie at one continuous unplanned stop each. |
| Compare downtime between DEMO-01 and DEMO-03 | 45 minutes on machine 3 and 10 on machine 1. View machines retains precisely this pair. |
| What about production? | The same two, 2,000 and 1,500 units respectively. |
| Which hour had the highest waste on DEMO-01? | Six rates tied at 5.32%, starting at 00:00 through 05:00 UTC. Ask for waste units to change the measure. |
| Which defect has the highest share on DEMO-01? | D-A with 50 of 70 tags, or 71.43%. A share cannot establish a cause. |
| What needs attention on DEMO-01? | Six consecutive breaches despite a 4.67% weighted rate, dominant D-A tags and a continuous stop crossing two hours. |
| Which machine has the highest energy cost? | No supported metric. |
| Compare the last 6 hours | Ask the user to set the historical range. |

A single comparison uses one quantity. Mixed requests ask for clarification. The assistant retains the previous result for follow-ups. Name a machine after a tie. Explicit machine changes, persona changes, refresh and filter changes reset conversation context. Unknown machines, missing data, suppressed evaluations, duplicate hours and partial coverage must never create a fictitious winner. For hourly comparisons use contiguous, complete one-hour reports. Measured MTBF can be unavailable when no stop occurred.

## Screens and review

- In Machines, choose a measure and sort direction. Inspect an individual row or clear a pair filter. Case totals, reviews, recurrences and outcomes span all dates. The forecast uses the last point of the seven-day no-action scenario. The short fixture has insufficient history. Charts and tables use the same scoped service records as the chat.
- In Overview, inspect the manager, operator and reviewer shortcuts. They filter the machine queue by lifecycle status across all dates. They grant no permissions. Signals are read-only. Open a bar or tag to inspect source details. Inspect individual forecast history points with a click or keyboard.
- Export the overview and comparison as XLSX and PDF. Check machine, filter, timestamps, source references, percentages and blanks against the screen. Evaluation rows cover the visible page. Export is local to the browser and limited to synthetic review. Keep generated files out of the repository.
- In Knowledge library, search the eight practice scenarios. Answers change only local practice state. In a fresh D-B investigation, verify complete coverage and the accepted report revisions, then trace quantities to their source and unit. Missing evidence prompts collection. Uncertainty requires a human. D-A keeps its existing path.
- Run the question suite from frontend with `npx playwright test -g 'evidence answers'`. This uses independent in-memory API responses. Run the browser profiles in [workspace checks](workspace.md) for integration and screenshots. Database, cloud and tenant checks remain separate.

No deployment or release clearance. See [decision 0021](adr/0021-evidence-review.md).
