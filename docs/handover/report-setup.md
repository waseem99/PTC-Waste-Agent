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
