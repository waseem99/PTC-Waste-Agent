# Assisted shift review

Use a disposable, local SQLite fleet fixture. No tenant, private files or cloud account is needed for offline checks. Keep the current test deployment unchanged.

## Offline acceptance

1. Run `python -m pytest -q tests/test_azure_review.py tests/test_operations.py tests/test_shift_supervisor.py`. The HTTP and identity fixtures are simulated. Run `python -m qa.check_responses` for nine offline assertions and `python -m qa.check_shift_provider` for the 32 ranking pairs. Offline checks must produce no billable requests.
2. Run `bash qa/run_fleet_acceptance.sh` against disposable databases on loopback. The browser tests include the assisted review in both fleet and history suites. In read-only mode the operator question box remains available without the investigation button.
3. In the operator console, open Briefing and select **Investigate this shift**. Verify the line, time, provider and synthetic badge. Opening the panel must only load evidence. Ask “Compare inspection results with unplanned stops”. Check the two counts against the source list, the joint hours and the proposed human check.
4. Ask “What supports that?” and “What else should I check?” Check subject retention and alternative evidence. Try “Waste kyun barha?” on a declining window. Confirm the premise is challenged, the rates use total waste divided by total production and the delta uses percentage points. Ask for the comparison in English to switch back.
5. Try “Approve the case” and an unknown equipment ID. Require clarification without a command. A supported comparison of known lines switches to the report filter. A shift forecast returns to the shift view. See [operator acceptance](operator-acceptance.md) for the separate signed, local-only profile. Missing coverage must hold. A new role, line or window must clear the active review. Confirm a stale snapshot returns 409 and requires reload. Cancel during a delayed reply and verify no result is displayed. Cancellation cannot retract a submitted request or its cost.

## Optional one-request check

Only after separate authorization for access and cost, use an isolated server process with these environment settings. Never copy keys into source, UI, chat, screenshots, command history or CI.

| Variable | Value |
| --- | --- |
| APP_MODE, AUTH_MODE, DEMO_WRITE_ENABLED | synthetic, demo, 1 |
| DEMO_PROVIDER | azure |
| AZURE_OPENAI_ENDPOINT | HTTPS Azure resource origin or that origin with /openai/v1/ appended. No query or API version |
| AZURE_OPENAI_DEPLOYMENT | Responses deployment name with strict function support |
| AZURE_OPENAI_AUTH | identity by default. Use a system-assigned managed identity with Cognitive Services OpenAI User scoped to the resource |
| AZURE_OPENAI_API_KEY | Only for explicit AZURE_OPENAI_AUTH=key. Inject the secret server-side from the vault. An identity invoking the model directly needs no vault secret |
| AZURE_OPENAI_CALL_LIMIT | Set 1 for this check. Default 24 attempts per rolling day per process. Valid 1–100. Zero or malformed values stop Azure calls |

Run `python -m qa.check_responses --live-one` once in that process. This first runs offline checks, then attempts a single billable plan on an invented fixture. Require accepted status with both quality and stops, and a zero exit. Record only status and check names. A fallback is a failed connectivity test. This does not establish model accuracy on factory reports. A fresh process resets the guard.

For an independently approved interactive trial, require an isolated loopback server, test identity and private access. Check the provider badge before submitting. Record whether the plan was accepted, rejected or unavailable. Compare the evidence and next check with a reviewer. Do not expose this gate publicly. Never enable it for operational or client data.

## Rollback

Unset DEMO_PROVIDER and all Azure settings to stop Azure calls, then restart the isolated backend. Disable demo writes to hide assisted review. Revert the feature commit for full removal. No migration or data restore.

## General assistant and drawer

Run `python -m pytest -q tests/test_general_assistant.py` and the general assistant browser test in the interactive fleet. Test identities and responses are simulated. The browser fixture asserts the submitted scope, retained topic, conflict behavior, opt-out and approval boundary.

On an authorized synthetic session with the provider configured, open the general assistant. Verify that opening chat does not spend an attempt. With all four machines available on the complete short fixture, ask “Where should I focus first?” Expect the third line with 110 of 294 waste units. Check the Azure selection label separately from the local source label. Ask “Why that machine?” and “What else should I check?” Follow-ups must preserve focus and advance until evidence is exhausted. Switch to another line to verify isolation. Check “Approve this case” returns a human review response. Turn off Azure and repeat a fleet comparison. The weighted answer must be unchanged. Verify that a model limit or failure is labelled as a local result.
