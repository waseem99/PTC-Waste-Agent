# WA-024 · Synthetic decision review

Related work follows WA-021, WA-029 and WA-034. Keep the preceding factory build independent.

1. Reproduce baseline-only scenario answers, ignored objectives, threshold ambiguity and nonconsecutive breach counts using four invented machines.
2. Share evidence checks, deterministic math and objective-specific investigation guidance between the assistant and Factory.
3. Verify filters, scenario controls, trend windows and source health against synthetic services, including incomplete and restricted profiles. No live actions or rollout.


## Review with the four-machine short fixture

Open Factory or use Ask Waste Agent. Use View factory to inspect a result. Check the applied UTC window before interpreting any comparison. The following are synthetic test values.

| Ask | Expected evidence |
|---|---|
| If DEMO-03 reduces waste by 20%, what would the combined waste rate be? | Remove 22 of 110. Site waste moves from 294 to 272 with production fixed at 7,700. The rate moves from 3.82% to 3.53%. |
| How many waste units must the factory remove to reach 3%? | At most 231 can remain. Remove at least 63. With the previous scenario applied, 41 remain to remove. |
| Which machines have waste above 4% and downtime under 30 minutes? | DEMO-01 only. Check both conditions and change the match mode to Either. |
| Which machines had waste between 3% and 5% inclusive? | DEMO-01 and DEMO-02. |
| Which machine should I investigate first for downtime? | DEMO-04 at 60 minutes. Change the objective to waste units and verify DEMO-03 at 110. |
| Compare first 8 hours with last 8 hours for DEMO-03 | 56 / 1,000 then 54 / 1,000. The rate fell 0.2 percentage points. |
| How many consecutive hours was DEMO-03 above target? | 14. Verify dates against the hourly evaluations. |
| Which machine has the highest waste per 1,000 units? | DEMO-03 at 55. |
| Show report health | Each short-fixture machine has 16 reports with no uncovered time. Confirm the last interval revision against its source. |

The simulator displays a relative reduction and an absolute waste rate goal separately. Set an objective on Summary to update the investigation card and the management export. On Trends, leave the hours blank for halves. Otherwise the two windows start and end at the selected boundaries and can skip the middle. Each bar pair uses its own scale. Data health distinguishes missing time, lag to the selected end, warnings and latest source metadata. Revision labels do not count historical corrections.

## Negative checks

Use the mixed-history fixture to verify that missing coverage withholds the simulation. Try an out-of-range percentage, unequal windows, an unsupported metric or an unnamed investigation after a comparison. Verify no action is submitted. Use the assistant fixture suite with `cd frontend && npx playwright test -g "evidence answers"`. Run the dashboard and short fleet profiles separately. See [decision 0023](adr/0023-decision-review.md) for limits.
