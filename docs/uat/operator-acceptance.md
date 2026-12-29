# Operator acceptance runbook

Use an isolated checkout, development dependencies, Chromium and empty temporary SQLite databases. Keep provider configuration unset. Record the exact revision from the [candidate manifest](../release/operator-candidate.md) and verify the commit attached to the CI run. Use invented data only.

## Reproduce

| Command from repository root | Evidence |
| --- | --- |
| `python -m pytest -q -s tests/test_operator_acceptance.py` | Scoped signed reads, invalidation, command authorization, trace, late records, failure and retry |
| `python -m qa.check_responses` | Local planning, unsupported requests and safe fallback |
| `bash qa/run_fleet_acceptance.sh` | Fresh read-only fleet, interactive fleet and extended-history suites |
| `bash qa/run_native_browser.sh` | Native fixture followed by a fresh signed synthetic console, distinct identity and database |
| `PARTIAL_SCOPE_FIXTURE=1 bash qa/run_native_browser.sh` | Separate partial-scope read-only regression |

The browser artifact under frontend/test-results contains operator-events.jsonl and screenshots/operator-entry-1440.png, operator-entry-390.png, operator-forecast.png, operator-transcript.txt and signed-operator.png in the screenshots folder. Scripts start only disposable loopback processes. The signing fixture simulates token issuance. It cannot validate a real directory, managed identity or provider.

## Question and evidence checks

At 1440×900 and 390×844 start on Briefing. Select **Ask agents** once. The question field must receive focus. On fleet line 3 at 16:00 UTC on 1 January 2020, compare “Shift end forecast”, “Where will CYG3 finish this shift?” and “How will the shift end?” directly and while investigating. Check the source label when switching.

| Basis | UTC | Expected evidence |
| --- | --- | --- |
| Shift to date | 10:00–16:00 | 40 / 750 = 5.33%. Synthetic estimate 5.27% by 18:00 |
| Rolling review | 08:00–16:00 vs 00:00–08:00 | 54 / 1,000 = 5.40% vs 56 / 1,000 = 5.60%. Down 0.20 percentage points |
| Fleet report filter | 00:00–16:00 | 110 / 2,000 = 5.50% vs line 2 at 54 / 1,800 = 3.00%. The extended history fixture has a different line 2 |

Ask “Why did waste rise?” and “Waste kyun barha?” Both should correct the premise. Ask “What should I check next?” repeatedly. Require another eligible check or a reason to wait. Check MTBF against machine states and distinct failures, Quality against inspections and Guide me against permitted paths. Change evidence or simulate a stale snapshot. Reload before continuing. Check a delayed response after cancellation never appears. No case change through chat.

## Signed profile and observer

| Actor | Expected result |
| --- | --- |
| Manager with grant | Open the console, assign a case. A separately enabled observer can evaluate this line |
| Assigned operator | Resume, start, record an action and submit. Cannot verify it |
| Independent reviewer | Reject or verify the first eligible measurement. A failed review resumes investigation on the same case |
| Missing token, unauthorized line or wrong role | Denied. No additional case or audit mutation |

The automated fixture exercises the observer without a browser. For a controlled synthetic process use APP_MODE=synthetic, AUTH_MODE=verified, OPERATOR_REHEARSAL=1 and OPERATOR_OBSERVER=1 with an isolated SQLite DATABASE_URL. Supply a valid authorization header over protected standard input only. Never use a token argument or put credentials in logs. The reproducible offline option is the pytest command above.

`python -m backend.agents.arrival --equipment DEMO-01 --once --as-of 2020-01-01T16:00:00+00:00` evaluates the fixed historical clock once. Omit both temporal switches for a foreground pass every 30 seconds against current time. Historical seeds are outside that live lookback. Stop on expiration or authorization failure. Never install this process on the test deployment.

Check one assessment per unchanged report and at most one case per breach key. Interrupt a transaction and replay. Correct a report, then supply late inspections against explicit schedules. Verify new versions reference the same window and no extra case. For an action, trace assignment through failed evidence, a second action, missing evidence, restart, replay and independent approval. Unauthorized approval returns 403, stale commands return 409 and identical retries return the earlier result. Compare case IDs and timestamps in the event trace. Keep the real acceptance record private.
