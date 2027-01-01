# WA-024 · Floor briefing and guided checks

## Decision

Home lists each reporting line over its waste target, highest rate first.
An aligned shift gets a local spoken briefing once per distinct update.
A blocked player leaves the figures and a manual replay on screen. The
idle countdown waits for the briefing to finish. Typing, switching views
and muting interrupt speech. A late playback event cannot start a check.

A general waste question opens the floor. An explicit line selects that
machine. Asking for all lines opens a comparison. In the floor chart, sum
waste and production across the four lines for each hour, then calculate
the cumulative percentage from those counts. Require matching windows,
source IDs, report IDs, totals and complete intervals. Hold the affected
curve when any contribution is missing. The shift and UTC day use the
existing three-hour pace and apply the recovery assumption only to future
waste at the same volume. Both projections are simulations.

Show a single matching defect family and channel when unambiguous. Allow
a manual change. Keep the selector where evidence cannot decide and label
practice pairings. Only an eligible leading match can preview the next
agent after speech. Confirmation is still required to start a rehearsal.

Show the current standard from the pinned check beside the schematic.
A single matching marker can zoom. An illustrative area or an unknown
location still needs confirmation. No new coordinates are inferred.

## Evidence and recovery

The action history reads the case journal for its pinned revision. Tie
each recheck to its own row, even after the case advances. A green recheck
only records that the new reading passed. Persistent loss and recurrence
stay visible in red. Recognition of recovery still requires two improving
reports and a different reviewer under [ADR 0058](0058-corrective-action-verification.md).

Run the frontend build and `bash qa/run_equipment_views.sh` against the
disposable fixture. Exercise the intake drill separately. The UI needs no
change to report collection, credentials, schedules, storage or services.
Revert this frontend change to restore the preceding presentation. Keep
all recorded attempts and reports.
