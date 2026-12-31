# Agent operations rehearsal

Use disposable synthetic data and loopback access only. See [decision 0032](../adr/0032-agent-operations.md). Never use live reports or submit credentials in chat.

## Offline acceptance

Run from the repository root with the development dependencies installed.

```sh
python -m pytest -q tests/test_operations.py tests/test_operator_library.py tests/test_shift_supervisor.py
python -m qa.check_shift_provider
bash qa/run_fleet_acceptance.sh
```

Expect 32 deterministic comparison fixtures and zero provider requests from the offline comparison command. The browser matrix generates 2,160 distinct ordered two-measure prompts in English, Roman Urdu and Urdu, followed by a line change and return. Check all 6,480 turns for values and ordering. The separate handwritten examples exercise corrections, ambiguity, stale versions and misleading input. Neither scripted set measures real-world language accuracy.

1. In Operator mode open Activity. Select each line and inspect the report IDs, cutoff, gaps and next check. Compare the aligned fleet with the incomplete history fixture. An empty match list differs from an unavailable comparison. Confirm readability at a narrow width.
2. Begin a measured technical review. Confirm the physical observation. Try “I checked again, the reading was 95”, then “not sure”. The suggested value must clear. Try “reading 45 or 55”. No save should occur. Confirm a single supported value with a reference. Check the recorded correction and branch choices.
3. Ask for two measures on a different line and then “where were we”. Confirm the original saved case and current evidence. Clear the conversation and verify that the shortcut no longer opens a case.
4. Compare the staged training workbook revision against its current edition. Review unmapped tags, checklist differences and parameter changes. Confirm no automatic publication or reassignment.
5. Verify that two comparable improvements with no third report show sustained at two and waiting at three. A recurring case needs review even when earlier readings improved. No automatic approval or closure.

## Optional independent monitor

Use the same disposable SQLite DATABASE_URL as the seeded synthetic application. Set APP_MODE=synthetic, AUTH_MODE=demo, DEMO_WRITE_ENABLED=1 and DEMO_MONITOR_ENABLED=1. Set DEMO_WATCH_PERIODS to an integer from 2 through 6 (default 2). Keep partial-scope review disabled.

```sh
python -m backend.agents.operations --once
python -m backend.agents.operations --once
```

On a fresh four-line fixture the first pass writes four assessments and the immediate second pass writes zero, provided evidence and UTC hour are unchanged. Inspect the audit trail and confirm unchanged case versions. For repeated observation omit --once. The default interval is 300 seconds and --seconds accepts 30 through 3600. Stop the process after rehearsal. No schedule is installed.

## Optional Azure ranking

No provider is required for the preceding checks. For a separately authorised synthetic test, use a compatible tool-calling deployment. Configure these values only on the isolated backend.

| Setting | Value |
| --- | --- |
| APP_MODE, AUTH_MODE, DEMO_WRITE_ENABLED | synthetic, demo, 1 |
| DEMO_PROVIDER | azure |
| AZURE_OPENAI_ENDPOINT | HTTPS resource origin ending in .openai.azure.com or .services.ai.azure.com, optionally followed by /openai/v1/ and no query |
| AZURE_OPENAI_DEPLOYMENT | Deployment name |
| AZURE_OPENAI_AUTH | identity (default) for a managed identity permitted to invoke the deployment |
| AZURE_OPENAI_API_KEY | Only with explicit key authentication through a server-side secret store |

The Azure client uses /openai/v1/responses. See [assisted review](azure-responses.md) for the one-request check and limits. Identity uses the cognitive services scope. No implicit change to key authentication on identity failure. Keep the application on loopback and use the local demo command gate. Ask a shift question and explicitly request ranking. Confirm the selected engine and comparison. Test unavailable access and verify rules fallback. Remove settings after the test.

Only with separate cost approval and AZURE_OPENAI_CALL_LIMIT=64 in a fresh evaluation process, `python -m qa.check_shift_provider --provider azure` attempts 64 potentially billed requests, two tool orders per fixture. Record accepted choices, first-choice matches, stable pairs, fallbacks and matches including fallback separately. Review every mismatch. The local alternative requires its own loopback configuration and --provider local. Provider choice is never automatic in this evaluation.
