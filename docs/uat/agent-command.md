# Agent command centre acceptance

Use the [local team setup](operator-team.md#setup) on a disposable synthetic fixture. Use the existing opt-in local retrieval steps for additional hours. No client export, provider, credential or external endpoint is required.

| Exercise | Check |
| --- | --- |
| Open the prefixed fleet | The three specialists lead the briefing. The fresh shift shows machine 3 at 5.33% and an illustrative 5.27% by 18:00 UTC. Check the hourly references separately from the report filter. |
| Ask “Which machine first?” then “Why that one?” | Check the current priority and its evidence. The active machine stays selected. Equal priorities require a choice. The history fixture with different cutoffs withholds ranking. |
| Pick machine 3 and say or type “Sample par D-B hai”, “nahi D-A”, “ab kya karun?” | The new defect replaces the first and the agent requests the channel. “Channel 1 hai” highlights Inspection. “pata nahi” pauses the handoff. Provisional input leaves the case unchanged. |
| Open Team handover or type “shift ka khulasa” | Review all four lines, visible open work, previous steps, consumed reports and outstanding verification. Expand unstarted cases separately. Compare operator and manager scope. |
| Mark all seen | An identical refresh produces no duplicate. A resolved alert can return. Confirm no case or report changed. Check mobile width and Escape. |
| Save a measured check and reopen the console | Follow [the guided workflow](operator-team.md#operator-acceptance) under the same persona. Select the saved case in Team handover and continue from its current version. A different owner must not see the operator's case work. |
| Interrupt an observation | After one hour without another saved operator step the reminder appears. A repeated incident still requires supervisor review. A new saved observation resets the timer. The automated test advances only the local test clock. |
| Ask “Did it work?” or “action ka asar?” | Require a specific case when several qualify. Missing evidence stays pending. Failed or competing outcomes trigger review. Only independently verified, sustained improvement in both feeds is green. |

## Automated checks

```sh
python -m pytest -q tests/test_command.py tests/test_operations.py tests/test_team.py tests/test_operator_library.py tests/test_adaptive.py tests/test_shift_decisions.py tests/test_shift_lab.py
bash qa/run_fleet_acceptance.sh
```

The outcome matrix checks 288 combinations of status, inspection result, evidence count and recurrence. The notification browser test changes a local API response to exercise disappearance and return. Language fixtures test supported phrasing only. Review command-centre.png, command-route.png, command-handover.png and command-mobile.png in the synthetic browser evidence.
