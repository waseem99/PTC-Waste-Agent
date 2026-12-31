# Factory questions and review

WA-024 with WA-021 and WA-034. Reproduce incorrect totals, differences, ranks, threshold and exclusion questions first. Share deterministic calculations between synthetic chat and a factory view. Verify multi-turn scope changes, individual stop duration, incomplete evidence and out-of-order ingestion before review.

## How to check the factory view

Use the existing disposable four-machine synthetic fixture with history off, a complete 00:00 to 16:00 UTC window on 1 January 2020 and the standard names or configured display prefix. Open Factory and verify that totals refer to the visible selection. Change selected machines, filter by a measure and sort the breakdown. Use the leading machine to open its underlying evidence. Reset restores all machines. The assistant shortcut **Summarize displayed machines** explicitly uses the displayed set. For a new question outside that shortcut, specify the desired machines or ask about the entire fleet.

| Question | Expected result |
| --- | --- |
| What is the combined waste rate for all four machines? | 294 waste units from 7,700 produced, or 3.82%. |
| Which machines exceeded 5% waste? | Machine 3 alone, at 5.5% across the applied window. |
| Which machine has the second highest waste rate? | Machine 1, at 4.67%. |
| Which machine has the highest waste rate excluding DEMO-03? | Machine 1. Machine 3 must be absent. |
| Compare DEMO-01 and DEMO-03 on waste and downtime | 4.67% and 10 minutes versus 5.5% and 45 minutes. |
| What is the difference between them? | 0.83 percentage points and 35 minutes. |
| Which machine has zero stops? | None of the four. |
| Which machine had the longest single stop? | Machine 4, 60 minutes within the window. |
| Which machine should I investigate first? | Machine 3 accounts for 110 of the 294 units, or 37.41%. Check its tags and breach hours. |
| How much production did DEMO-01 lose from downtime? | Decline to infer lost production without a verified production speed. |

Choose **View factory** on a comparison. Check the selected machine names and filter before exporting. Excel and PDF include the selection, filter, UTC period, units and report and state source references. For a threshold of more than 5% the filtered rate is 5.5% and machine 3 accounts for all shown waste. With no matching machines the screen shows no results and offers a reset. In the mixed history profile, machines with incompatible time coverage prevent a complete total. Select machines 3 and 4 for a fully covered comparison of 170 units from 4,400 produced.

## Interpretation and limits

Rank positions use distinct measured values. Ties share a rank. Top or bottom groups keep every tied machine at the boundary. Rates are compared before display rounding. An absolute rate difference is in percentage points. Total downtime sums machine minutes, including simultaneous stops on different machines. The largest recorded waste quantity determines review order. Thresholds typed in the factory view only filter this view. They do not change approved targets or launch investigations.

The assistant supports up to six measures in a comparison, one numeric filter at a time and two machines for a difference. Apply a threshold first, then ask about the matching set. Conversation state stays in the current session. A new comparison, explicit scope, clear chat, machine, date, persona or refresh can replace the context. Case and action history spans all dates. Counts and rates use the existing service definitions. Real exports, live agents, root causes, financial effects and production decisions require separate evidence.

## Regression checks

From frontend, run `npx playwright test -g 'evidence answers'` for independent synthetic question checks. Run the existing history, short fleet, interactive, native and partial-scope browser profiles described in [workspace checks](workspace.md). Inspect synthetic screenshots in the browser evidence artifact.

From the repository root, run `python -m pytest -q tests/test_ingestion.py tests/test_fleet_reconciliation.py`. A malformed revision leaves the current facts intact. A replay cannot reinstate an older revision. A rejected source suppresses the rate until a valid successor is accepted. The synthetic adapter contract accepts waste workbooks and separate quality JSON. The tests make no claims about actual export compatibility.
