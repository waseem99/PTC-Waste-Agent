# 0055 · Operator monitoring and handover

WA-024, extending ADRs 0052 to 0054. Synthetic development only.

## Operator decisions

One visible session polls the four-line report feed every 30 seconds and on return
to the tab. The command view, tools and workspace share it. Each machine and
metric has a separate incident. Rank critical events ahead of warnings, with
waste first on ties. The operator can expand the watch while viewing another
panel. Preserve an open check, speech or draft. A read error shows a retry
and suspends automatic routing. No background system notification is assumed.

When an unacknowledged breach reaches idle Home with a matching report window
and available library, allow ten seconds to defer. Open Technical for that
machine and reason. Never create or complete a case on a timer. The other
alerts remain available. Deduplicate unchanged alerts during the session.
An operator can explicitly re-open the investigation.

Suggest a family only from a unique same-machine match with supporting
report evidence. A channel needs an unambiguous path or a unique library
channel. Ties, conflicting channels and held evidence require operator input.
The operator confirms an observed defect before any change is sent.

## Location contract

The optional private illustration pack can include a reviewAreas list in its
manifest. Each record has a component label and integer left, top, width and
height on the wireframe canvas. Accept at most 32 distinct, in-bounds areas.
Disallow collisions with visible feature labels. The wireframe endpoint returns
normalized rectangles. The UI distinguishes dashed review areas from feature
points and falls back to the overview for unmapped components. Neither type
confirms a physical location or supplies a standard. Validate with the owner.

## What recovery means

A shift signal turns green only after an observed breach and two on-target,
consecutive hourly cutoffs with aligned coverage and no other active breaches.
Repeating a cutoff cannot advance the count. A gap, new shift or target change
starts a fresh confirmation period. Recurrence re-arms the incident. These
indicators are session-local. They do not certify an intervention.

The separate rehearsal shows progress at 15 and 30 simulated minutes. Delayed
evidence pauses the check. Both rates must improve and a different reviewer
must confirm before the case is verified. A failed check or recurrence prompts
reinvestigation. An improved rehearsal never overrides a high floor reading.

## Verification and reversal

Run the equipment-view Python tests, build the frontend, then run
`bash qa/run_equipment_views.sh` with the generated fixture. Check all seven
images remain unchanged when the optional areas are present. Use no client
data in snapshots. Restore the prior application image and previous read-only
pack together to revert. No database, permissions or worker migration.
