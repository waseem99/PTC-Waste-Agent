# WA-024 · Synthetic analyst checks

1. Reproduce incorrect longest-run scope, reversed goal arithmetic and unqualified overdue totals.
2. Add transparent ranking, bounded scenario planning, evidence comparisons and observation tracking. Share calculations across chat and Factory.
3. Check ambiguous prompts and adverse data against independent counts. Verify the dashboard and role controls on synthetic records only.

## Short fixture walkthrough

Use a freshly seeded four-machine workspace with history disabled and the original full UTC range. The copy of the procedure library in old test databases may predate the extended D-B evidence checks. Preserve any existing work.

| Ask | Check |
|---|---|
| Which machine has the longest streak above target? | DEMO-03 has 14 consecutive hours. DEMO-04 has 12. DEMO-01 and DEMO-02 each have six. |
| What is the minimum percentage reduction in DEMO-03 waste needed for a 3% plant waste rate? | At most 231 of 294 units may remain. Remove 63 of 110, or 57.28% rounded up. |
| Can we get below 3% factory waste by improving DEMO-04 alone? | Strictly below requires removing 64 units. Only 60 are available on this machine. |
| If DEMO-03 cuts waste by 20% and DEMO-01 by 10%, what is the factory rate? | Remove 22 and seven. The numerator becomes 265 and production remains 7,700. |
| What about the remaining gap to a 3% factory target? | Retain both reductions. Another 34 units are needed. Open Factory and adjust each input independently. |
| Prioritize waste, downtime and reliability | DEMO-03 and DEMO-04 tie under equal weights. Change the weights and compare the raw figures. |
| What is the root cause for DEMO-03? | Compare one hour with downtime against 15 hours without. Report the observed difference of +0.11 percentage points and ask for verification. |
| Which machine has the most overdue investigations? | No authoritative due dates. Ask separately for unresolved cases older than 48 hours. |
| Show emerging issues | Check rising rates, incomplete history and recurring cases. Alerts are shown in the workspace on review. |
| Track recommendations for DEMO-03 | No invented improvement without a measured review. Compare pending and completed examples, then test a superseded baseline. |

The summary surfaces review prompts automatically. The Investigation signals tab pairs aligned reports with machine state and shows action comparisons separately. A tie or missing measurement cannot authorize any operation. See [decision 0024](adr/0024-production-analyst.md) for formulas and limits.
