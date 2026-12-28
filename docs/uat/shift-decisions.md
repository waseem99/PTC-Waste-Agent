# Shift decision rehearsal

Start with the fresh synthetic profile in [operator team](operator-team.md). Use the local training setup and the default training bands only. No tenant or model access is needed.

| Check | Expected observation |
| --- | --- |
| Select line 3 and open Review with agents | Critical at 5.33% with an estimate of 12.67 further waste units. At 18:00 UTC unchanged pace gives 5.27%. Three chronological one-hour checks are available. |
| Compare options | A hypothetical 20% reduction now yields 5.01%, waiting one hour yields 5.14%. Targeting D-A or D-B separately yields 5.05% or 5.23%. No physical action occurs. |
| Ask “When will it go critical on line 3?” and “How reliable is it?” | The band is already reached. Show the error and the flat baseline with a small-sample caveat. |
| Choose D-B then channel 2 and ask “Why this station?” | The reply uses D-B. Inspect the ranked hypotheses and matching times. Unsure pauses. Start again clears the selection. |
| Choose D-A then channel 1, review the station and reselect the observed mapping in preview | Inspection is highlighted. On standard advances the focus. A changed report suspends the old handoff. No write occurs. |
| Compare disagreement, absent coverage and withdrawn guidance fixtures | Request the missing evidence or a reviewed mapping. Never infer a cause or a favorable outcome. |
| Observe an unsuccessful follow-up | Expect a remaining check for reassessment, escalation when exhausted or recurring, or quality review for competing defects. No automatic case transition. |
| Run the local monitor twice at the same cutoff and hour | One assessment per line, then zero changes. Manager history includes the triggered review. Operators cannot read the saved manager history. |

For a priority change use the local simulator from 0033. Process three consecutive recovery batches starting at hour 16, then one persistent batch at hour 19. The first line becomes the priority at 19:00 and the third regains priority at 20:00. After each batch allow a visible refresh. An open review must not silently switch equipment.

## Reproduce

```sh
python -m pytest -q tests/test_shift_decisions.py tests/test_team.py tests/test_operations.py tests/test_operator_library.py
bash qa/run_fleet_acceptance.sh
```

Inspect decision-review.png, decision-phone.png, team-rehearsal.png and guided-check.png in the browser evidence archive. The browser test for stale handoffs replaces a response. The simulator writes generated inputs to a disposable local database.
