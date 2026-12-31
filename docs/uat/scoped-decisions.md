# WA-024 · Operator review on synthetic fixtures

Use a fresh disposable four-machine profile without extended history. Run `bash qa/run_fleet_acceptance.sh` with local prerequisites for all profiles. The history profile has different coverage. On it, restrict the comparison to machines 3 and 4 over the common 16-hour period.

## Four-machine checks

| Action | Expected evidence |
| --- | --- |
| Ask “How much waste came from machines 1 and 3 combined?” | 180 waste units across 3,500 produced. |
| Ask “What if we take machine 3 offline?” then open Factory | 184 waste / 5,700 produced, down 2,000 units of output. No command or redistribution. |
| In Capacity, choose Below 3%, a 20% maximum and four slots | Baseline 294 / 7,700. Strict goal requires 64 whole units. Caps of 14, 10, 22 and 12 leave a gap of six. |
| Reduce to two slots, then set the cap to 50% | Gap of 28 at 20%. Two machines suffice at 50%. Check that exclusion stays a separate calculation. |
| Open Summary, configure the stop threshold to one and reset | Partial UTC day, 294 / 7,700 and four machines flagged at one stop. Reset returns to two. Check mobile width and verify no write. |
| Ask whether downtime caused waste on machine 3 | Compare available observations and require investigation. Incomplete evidence must never become a causal finding. |

## Additional automated evidence

- The two-hour question fixture exercises tied leaders, replacements, constrained follow-ups, informal English, selected Roman Urdu phrases and requests requiring human review.
- The second ledger shuffles display order and uses different names and counts. With 32 waste units across 1,000 produced, below 3% requires three removals and at most 3% requires two. Machine 1 contributes 7 of 32 waste units (21.88%) and has a 7% waste rate. Test a rejected on-device response with extra numbers, duplicate fields or conflicting intent.
- Run `python -m pytest -q tests/test_mixed_feed_review.py` for delays, reordering, corrections, identical replay and a duplicate masking a missing slot. Verify unavailable totals on the affected feed and preserved coverage on the other feed.

These checks use authored examples and a simulated model interface. They do not measure accuracy on unseen operator traffic or validate real files. See [decision 0026](../adr/0026-scoped-decisions.md).
