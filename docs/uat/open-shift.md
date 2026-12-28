# Open shift · operator and QA guide

Use an isolated synthetic dashboard. Open **Operator console → Factory demo → Open shift**. A seed identifies the starting conditions. Record the seed, decisions in order and build revision to reproduce a run.

## Compare two responses

1. Load seed **109**. On the first machine choose **Simulate D-A response**. At hour two the fleet has 52 waste units from 960 produced, nine fewer waste units and four fewer produced than observing. Waste is 5.42% versus 6.33%. An intervention can also fail to reduce waste on another seed.
2. Choose **Undo hour** and **Observe next hour**. The two bars and totals now match. Restart and repeat the original response to reproduce the first result.
3. Observe through hour three. All lines should withhold responses. Expand **Decisions and report downloads**. Inspect the delayed quality entry. No zero reading should replace it.
4. Advance once. The prior entry now has a receipt with 16 inspections. Select machine four. Open **Work with agents** and check the disputed evidence before continuing. A contested inspection must hold station advice. A later priority change should preserve the selected machine.
5. Observe to hour eight. Check the totals, return to hour three and verify the delayed report is still pending at that point. Try **New shift** and reload the displayed seed. Closing the exercise discards decisions. QA cases and assignments must remain unchanged.

## Investigate the benchmark

Select **Agent benchmark**. Allow the first run to finish. **Back to shift** preserves the current exercise. Opening a forecast miss replaces it. Select seed 1 at hour six. The third machine projects 4.45%. Observe to the end without intervening and check the 5.47% outcome. The replay uses the evidence available at that hour.

Run `python -m backend.agents.shift_benchmark` for the fixed JSON report. A decision mismatch exits nonzero and includes examples. Run `python -m pytest -q tests/test_open_shift.py` for the comparison against the recorded baseline, receipt validation, state isolation and replay checks.

| Observation-only baseline | Result |
| --- | --- |
| Waste band and evidence agreement | 8,192 checks each, zero differences |
| Required holds and eligible investigations | 2,056 and 4,807 checks, zero differences |
| Priority including ties | 2,048 decisions, zero differences |
| First defect suggestion | 2,450 matches on 2,499 attempts across 3,673 active fault hours |
| Recent-pace reference error | 1.9556 percentage points across 5,120 estimates. The flat estimate performed better at 1.9191 |
| Recent-pace critical classification | 3,443 hits, 1,012 misses, 152 false alarms and 513 correct negatives |

See [predictive review](predictive-review.md) for the selected forecast and review margin. Passing the rule checks does not establish reliable forecasts. See [the evaluation limits](../adr/0039-open-shift.md). This exercise cannot authorize equipment changes, case closure or release.
