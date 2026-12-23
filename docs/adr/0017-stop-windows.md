# ADR 0017 — Count continuous unplanned stops by reporting window

WA-014. Supersedes the start-only synthetic rule in ADR 0015. For each machine,
count a continuous unplanned episode once in each window with positive overlap.
Adjacent unplanned rows form one episode. A return to running or planned
downtime separates episodes. A stop ending at the left endpoint or starting at
the right endpoint contributes nothing. Count carry-in even without a prior row
when coverage inside the window is complete.

Clip uptime and downtime to each window. Recompute total stops and MTBF from
state history across the selection. Never sum hourly or shift counts or average
ratios. Missing, overlapping or unknown states withhold affected results.
Zero stops or zero uptime withholds MTBF. Aligned shift slices use distinct
episode identities within the production day. Source event flags stay separate.

For the 10:55–11:05 UTC fixture each hour has one stop and 55 operating minutes.
Across 10:00–12:00 the one stop leaves 110 operating minutes. Hourly detail is
available for selections up to 24 hours. Wider selections still compute totals.
Default-stop eligibility requires review. The native candidate stays human-only,
official MTBF remains unavailable and no new model or write access is enabled.

No schema or infrastructure change. Use a fresh disposable fleet with history
off for the new worked example. Existing sources remain untouched. To revert,
restore the previous application and its matching synthetic fixture together.
