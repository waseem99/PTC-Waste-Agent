# Operator workspace • WA-020, WA-021, WA-022, WA-023, WA-024

This page covers workspace tools. Open the [focused Home](adr/0054-operator-command-center.md) for the current operator flow. See [local profiles](local-development.md).

Plan: separate the long report into navigable workspaces, expose comparison and drill-down, add form-based configuration, then connect contextual conversation to scoped evidence and the existing human-controlled workflows. Exercise desktop, mobile, read-only, interactive and verified boundaries on disposable synthetic fixtures.

## QA and demonstration

Use the standard synthetic build with four machines and history disabled for the hourly fleet fixture. No schema change or new environment variables. The existing isolated local QA connection is required for write tests. Preserve the browser origin. Never enable writes by rewriting proxy headers.

1. Open Overview and inspect the recorded hourly warnings. Click an hourly bar for the source record or choose a tag for waste versus inspection counts. Select Reliability for stop overlap and MTBF.
2. Open Machines and rank the same UTC window by rate, units or production. Open a machine for details. Filters apply on request. The case queue spans all dates.
3. From Ask Waste Agent ask “Which machine has the highest waste rate?”, then “What is contributing to this?” and “Which hours exceeded target?” Expect machine 3, 5.5%, D-A at 81.82% of tags and 14 of 16 hours on the standard short fixture. Use Review investigation to inspect the selected case. No inferred root cause.
4. Select a machine. Ask “Create an investigation”. A draft is available only in eligible write mode. Confirm once or leave without creating anything. Prefer an existing case when available. A manager assigns an owner. The assigned operator starts the investigation and opens the Technical Agent's approved synthetic decision tree. Record observations and submit for independent verification. The reviewer should see the measured outcome and audit trail.
5. Inspect Knowledge library and filter by D-A. In Administration, use the structured manager form for drafts. Only publish invented changes on an isolated test database. Verified library review uses separate approval and publication.
6. The short fixture has insufficient history for meaningful forecasts. Use the separate history fixture for the forecast demonstration. Don't represent synthetic results as client observations.

## Testing

Use the existing development dependencies, Chromium and `bash qa/run_fleet_acceptance.sh`. Test native and partial profiles separately with `bash qa/run_native_browser.sh` and `PARTIAL_SCOPE_FIXTURE=1 bash qa/run_native_browser.sh`. The optional on-device routing test uses a controlled substitute. Actual supported-device inference requires a compatible installed model. Browser tests store synthetic screenshots under frontend/test-results/screenshots.

See [decision 0020](adr/0020-scoped-assistant.md). No release approval or automatic deployment. Reverting the frontend changes restores the previous experience without a database migration.
