# 0050 · Scheduled report intake rehearsal

WA-034. Validate one report delivery chain without installing a robot, granting access or
using operational data. See the [onsite checklist](../handover/report-setup.md) and
[synthetic screen](../uat/intake-review.jpg).

## Scope

Browser rehearsal and web replay share the same contract. The offline CLI creates an
isolated, intercepted browser portal. It submits the report type and offset-aware
window, captures downloads via a partial file, validates the expected name and SHA-256,
then renames and verifies bytes. A mock transport exercises GraphReader's metadata,
revision and download checks without any credentials or network. Restart the independent
SQLite journal and replay all files. Temporary files and journal expire at CLI exit.

The web route runs the ingestion and investigation steps from generated workbooks in
memory, cached per scenario. It does not launch a browser, schedule external work, load
local files, accept URLs, access the private review service or write to the shared demo.
Open Intake from Agent home, or use “open report intake”. Evidence belongs to a
separate training window. Human verification is mandatory. The private review link
carries no data. A simulated category cannot choose a private action or close a case.

## Data and decisions

- Use the explicit feed and timestamp pair as the idempotency key. Require exactly
  four training machines, full non-overlapping coverage, offset-aware times and mapped
  headers. Hold changed bytes or mapping changes for review. Never advance past a
  missing file by treating it as zero. Reject whole malformed exports. Transport
  retries wait one and two seconds in the browser, simulated in the API.
- Use hourly incremental waste divided by summed production. Use distinct inspected
  units in two mutually exclusive groups divided by total sampled units for the
  provisional quality example. Show each group's rate separately. Never treat
  overlapping occurrence counts as unique units. No operational default is set.
- Apply the existing stop-window rule. Count a continuous unplanned episode once
  overall and once per touched hour. Exclude planned time from running hours.
- Compare both follow-up hours with baseline by exact fractions. Hold incomplete
  evidence, escalate failed improvement, require independent human review on success.
  Do not infer causation or claim that an intervention occurred.
- For the next-hour waste estimate, use the seven prior comparable daily windows,
  weighted by production. Require 14 consecutive same-hour observations minimum.
  The last seven one-step errors use only preceding observations. Report mean absolute
  percentage-point error. This is a synthetic check, not measured site accuracy.

No application database migration, permissions, schedules or cloud integrations.
Rollback restores the previous UI/API image. Keep the independent review service
and existing data volume unchanged. Production clearance is separate.
