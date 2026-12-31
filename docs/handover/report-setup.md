# Report collection | Onsite checklist

## Before travel

Use a development machine with Python 3.12, Node 22 or later, repository dependencies
and Playwright Chromium. Run from the repository root with a clean training environment.
Install prerequisites on the development machine before travelling.

```sh
python -m pip install -r requirements-dev.txt
(cd frontend && npm install --no-audit --no-fund && npx playwright install chromium && npm run build)
python -m pytest -q tests/test_intake.py tests/test_worker.py
python -m qa.intake_drill
bash qa/run_intake.sh
```

The drill also works from PowerShell with dependencies installed. The final browser
test uses Bash and loopback port 8000. No network is required for the drill after setup.
Expect 19 downloads, one delayed retry, 19 accepted, 19 duplicates after restart,
four machines and 38 journal events. All training files use a disposable folder.
The portal is simulated. Do not enter any passwords or upload customer exports.

## Onsite with the system owner

1. Confirm an approved workstation, operator and IT contact. Observe a manual export.
   Record whether the interface is a browser, desktop application or remote session.
   Record report names, filters, machine IDs, date format, timezone, file completion
   signal, naming, replacements, failure messages and the authentication process
   privately. Confirm an approved service identity and unattended access method.
   If only interactive login is permitted, use a supervised export. Do not automate MFA.
2. Obtain approved sanitised consecutive samples plus one delayed or corrected
   period. Collect the expected totals from the operator. Confirm whether multiple
   categories can apply to one unit, the correct denominator, planned-stop codes,
   state cadence, shift boundaries and historical coverage. Retain samples only
   in the approved location. Do not put them in Git, chat or the training application.
3. Agree the handoff with IT. Prefer a dedicated site with least-privilege read access
   to approved items. Confirm cross-tenant identity, permitted destinations, data
   residency, retention, logging, monitoring and owner approval before any transfer.
   If approval is pending, keep the exercise offline using invented fixtures.
4. Map the observed controls to the export adapter only after access is authorised.
   For desktop-only portals, replace the browser adapter. Do not remove the test
   origin guard or point the rehearsal at the site. Keep selectors outside Git.
   In the workbook mapping, bind the sheet and exact column names for machine,
   start and end plus each feed's values. Map machine aliases, state codes and
   categories before using the reviewed source adapter. The synthetic exercise
   assumes hourly waste, quarter-hour quality and illustrative hourly state files.
   Confirm each clock independently. No live state polling is enabled.
5. Before enabling a scheduled job, use an isolated approved test destination.
   Compare one window for all machines manually. Confirm a re-run changes no
   totals, a missing interval holds the decision, a revision requires review and
   a scheduled recovery succeeds. Confirm log redaction and who's notified.
   Record observed totals, timezone, exceptions and owner sign-off privately.
   Leave the scheduler disabled on any discrepancy. No machine writeback.

## Training checks

From Agent home select the third machine and open Intake. Complete delivery should show
33 waste units out of 620 and 36 affected samples out of 690. The continuous stop
from 10:55 to 11:10 UTC counts once overall and once in each of the first two hours.
The two post-action windows require independent review. Try Missing report and
Invalid file, then Late arrival. Check the collection log. No improvement must reopen
investigation. Sparse history must withhold the forecast. Review the action library
only from a named account and select a defect explicitly.

## Check stop and quality alerts before the onsite session

1. Open Studio, select the third line and choose Intake. Complete delivery
   should show four hourly alerts with the example limits. Quality starts at
   16 / 230 (6.96%). The 10:55–11:10 UTC interruption appears in two hours
   but counts once across the combined interval.
2. Acknowledge the 10:00 quality alert and simulate follow-up. The next
   readings improve, but the first still exceeds 4%. Expect reinvestigation.
   Raising the example warning limit to 5.5% leaves both readings inside
   the limit and requires independent review. No shared case changes.
3. Switch to 15 min. Look for 12 intervals and one combined stop. Change
   the scenario to missing and then recovered. Missing evidence must stay
   unknown and a retry must not duplicate a notification.
4. Choose Inspect layout, then Explore 3D layout. Rotate and select the knife
   unit. Check the associated reading changes. The dimensions and readings
   are illustrative. Record differences against the approved site layout.

Run these synthetic checks in a clean environment without DATABASE_URL.

```sh
APP_MODE=synthetic python -m worker --mode validate --feed states --state-minutes 15
APP_MODE=synthetic python -m worker --mode synthetic --feed states --state-minutes 15
python -m pytest -q tests/test_operational_alerts.py tests/test_worker.py
```

State collection requires an explicit rehearsal interval (15, 30 or 60 minutes).
Private state collection is disabled. Keep the real frequency unconfigured
until verified. In a separately seeded local synthetic database, managers
can use the intelligence CLI with publish-target --metric stop_count or
quality_defect_percent, --threshold and --critical. Use review-sample with
--start, --end, --inspected and --affected only for a reviewed training
sample. Run evaluate with that exact interval and a valid as-of time.
The review command never derives a denominator from defect occurrences.

For live reconciliation, capture one approved export per feed for the same
machine and time range, the local timezone, evidence of planned versus
unplanned stops, and how repeat defects on one unit are counted. Compare
an overlapping stop across two intervals and one whole shift. Confirm
warning and critical limits with the process owner before publishing.
Stop if permissions, report scope, data destination or transfer approval
are unclear. Record discrepancies without copying client data into Git.
