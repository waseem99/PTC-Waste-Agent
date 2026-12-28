# Three-agent rehearsal

Use a fresh local synthetic SQLite database and generated samples only. See [0033](../adr/0033-operator-team.md). No tenant, provider, real data or credentials are required.

## Setup

Start at the repository root in the development environment with the frontend built. These variables are limited to a local training session.

```sh
export APP_MODE=synthetic AUTH_MODE=demo DEMO_MACHINE_PREFIX=LINE
export DEMO_HISTORY_ENABLED=0 DEMO_WRITE_ENABLED=1
export DATABASE_URL="sqlite:///$(mktemp -d)/training.db"
python -m alembic upgrade head
python -m backend.seed
```

For browser testing use the approved loopback connection. Keep the same environment for the backend and optional local fixture commands. No code schedules a cloud job.

| Setting | Training default | Interpretation |
| --- | --- | --- |
| DEMO_SHIFT_START_UTC | 2 | Anchor hour, 0–23 UTC |
| DEMO_SHIFT_LENGTH | 8 | Hours per shift, 6, 8 or 12 |
| DEMO_WARNING_PERCENT | 4 | Inclusive lower warning bound |
| DEMO_CRITICAL_PERCENT | 5 | Inclusive critical bound, above warning |
| DEMO_RETRIEVAL_ENABLED | Off | Explicitly enable the disposable export rehearsal |
| DEMO_MONITOR_ENABLED | Off | Independent advisory handover process |

The values are illustrative. Confirm calendars, targets, defect classes, stations, procedures, quality review criteria and real report coverage before using operational terminology.

## Operator acceptance

1. Open the root with a configured prefix. Check all four headline rates and the solid and dashed series. Expect the third line to show 40 waste units over 750 produced, 5.33% critical at 16:00 UTC and 5.27% projected by 18:00. The full historical filter covers different hours. Switch to line four and confirm all three specialist messages change.
2. Ask “What did quality find on line 3?” and “Shift end forecast for line 3”. Check the inspection quantities, source references and time window. Review the Technical card. No cause or channel should be confirmed.
3. Select Inspect. In preview choose the first training channel for D-A. Open Preview guided checks. Try On standard, Non-standard, Still persists and Unsure. The rehearsal has no save operation. Check on a narrow screen.
4. As a local manager assign and start a measured automatic case inside the handoff window. Confirm its sample and channel. Choose Guided inspection, confirm the physical finding, record a referenced index only if required by the edition and confirm a station answer. Verify that no write occurs on selection alone. Check pause, resume and independent verification using the [continuous review procedure](investigation-loop.md).
5. Review Follow-up after the action. Missing data remains pending. Check separately for a waste reduction, a competing inspection increase, recurrence and a verified result. No operator response closes the case.

## Offline download rehearsal

```sh
export DEMO_RETRIEVAL_ENABLED=1 DEMO_MONITOR_ENABLED=1
python -m backend.ingestion.retrieval --hour 16 --story recover
python -m backend.ingestion.retrieval --hour 16 --story recover
python -m backend.agents.operations --once
python -m backend.ingestion.retrieval --hour 17 --story recover
python -m backend.agents.operations --once
```

Expect accepted, duplicate, then accepted receipts. Each accepted hour supplies four hourly waste records, sixteen inspections and four state intervals. Check the third line after each new hour. At 17:00 the actual rate is 4.80% and the conditional estimate is 4.67%. At 18:00 the actual is 4.40% and the forecast ends. Refresh the briefing or allow one visible polling interval. Historical filters do not automatically change.

Use a new fixture for `--story persist` to exercise a continuing high rate. Use `--hour 16 --count 2 --seconds 30` to rehearse repeated arrivals. Available fixture hours are 16–39. The default delay between consecutive requests is one hour. The simulator stops after the requested count or at the first unresolved error. Resume with the same hour and story after investigating an error. Never substitute an actual source export here.

## Regression

```sh
python -m pytest -q tests/test_team.py tests/test_operator_library.py tests/test_operations.py
bash qa/run_fleet_acceptance.sh
```

Review team.png, team-mobile.png, team-rehearsal.png and guided-check.png under the synthetic screenshot evidence. The browser change notification fixture perturbs a response only. The separate export rehearsal exercises actual synthetic storage.
