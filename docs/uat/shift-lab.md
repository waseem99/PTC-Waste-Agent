# Operator practice and import recovery

Use a fresh local fixture from [the team setup](operator-team.md#setup). Use generated samples only. For the scheduler exercise set `DEMO_RETRIEVAL_ENABLED=1` before starting the local app and in the CLI shell sharing the same disposable database. Leave retrieval disabled for normal use. Skip the earlier guide's download steps.

## Operator console

1. Open the console and immediately ask “Shift risk for line 3”. Check the reply against the briefing. Enter Focus mode. Confirm the state changes while investigating, waiting for a sample and monitoring follow-up. Turn on reduced motion and check that the text and evidence remain legible.
2. Open Session history and change the tool machine. Only questions and saved steps for that line should appear. Return to the original machine. Use “clear conversation” to remove session turns. Saved investigation records must survive.
3. Open Shift lab. Select each machine and use Play, Pause, Restart shift or a specific hour. Review the three agents and compare hourly quantities with the cumulative rate. Check the scenarios below.
4. On Failed response, change the response to effective. Expect review at hour six. Select observation to withhold the intervention. Check that changing a scenario restores its scripted outcome. Close with Escape and confirm that the console kept its previous machine and focus. Repeat at phone width. Practice sends GET requests only.
5. Under Prior cases, a fresh fixture should show an empty state. For existing outcomes use the defect filter, expand an action and follow the dated case. Confirm matching scope and edition. Pending quality evidence cannot support a preference. One recurrence or two failures requires review. Check that no procedure changes. The browser ranking fixture uses a stubbed read, separate from the backend ranking tests.
6. Try the commands “open shift lab”, “show prior cases”, “session history” and “show imports”. An operator cannot view Imports. Use a manager or reviewer for the remaining steps.

| Scripted exercise | Expected observation |
| --- | --- |
| Waste spike | Investigate at hour three |
| Conflicting defects | Waste and inspection leaders disagree at hour four |
| Successful response | Wait at hour five, request independent verification at six |
| Failed response | Escalate at hour six |
| Delayed report | Withhold the fifth result and reconcile at six |
| Recurring defect | Escalate the return at hour seven |

## Local scheduler

Run in the repository root with the setup above. Start only one scheduler. The first command intentionally stops after three failed quality attempts.

```sh
routes=waste=rejects,quality=samples,states=events
python -m backend.ingestion.schedule --until 18 --seconds 1 --routes "$routes" --interrupt quality
python -m backend.ingestion.schedule --until 18 --seconds 1 --routes "$routes"
python -m backend.ingestion.schedule --until 18 --seconds 1 --routes "$routes"
```

Refresh Imports after each command. Expect zero accepted batches with hour 16 pending, then two accepted, then no change. Expect four aligned lines through 18:00 UTC with 72 waste rows, 288 inspections and 20 state intervals. Review attempt counts and aliases. A reconciliation warning blocks progress. Inspect the receipts and fixture, then start over on fresh disposable data if necessary. Do not edit receipts to force progress.

The first run starts immediately. The default interval is 3,600 seconds between batches. Hours 16–39 are available and the stop hour is exclusive. The default aliases match each report name. Reuse the same options on restart. Use a new fixture with `--story persist` to keep waste elevated. No network or portal is involved.

## Regression

```sh
python -m pytest -q tests/test_shift_lab.py tests/test_adaptive.py tests/test_shift_decisions.py tests/test_team.py tests/test_operations.py tests/test_operator_library.py
bash qa/run_fleet_acceptance.sh
```

Review operator-focus.png, shift-replay.png, shift-phone.png and shift-imports.png in the synthetic browser evidence.
