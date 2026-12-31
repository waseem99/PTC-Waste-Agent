# 0054 · Focused operator views and specialist handoff

Proposed for synthetic development, extending ADR 0053. Refs #24, #26, #27.

## Decision

Use one conversation with specialist presentation states. Named commands route locally. The existing planner remains available for open-ended report questions. Keep case content inside the scoped review service. Voice is device-local and needs transcript confirmation. Operator entry is synthetic only. No changes to access, schema, ingestion, model roles or release eligibility.

| Priority | Operator acceptance |
|---|---|
| P0 · 01–04 | Minimal dark home, animated specialist, four compact readouts and highest shift-rate line chart |
| P0 · 05–08 | Three distinct identities, ambient status and waveform, sticky speaker with captions, voice or typed summons |
| P1 · 09–12 | Rank rates, group waste exceptions, surface quality separately, identify the rising defect or label insufficient evidence |
| P1 · 13–16 | Preserve machine at handoff, isolate requested comparisons, switch shift/day with three curves, dismiss unchanged notices |
| P2 · 17–20 | Open equipment automatically, zoom only an exact named anchor, one prompt, evaluate standard or deviation or unknown server-side |
| P2 · 21–24 | Source-backed action and next check, two simulated reports and independent verification, responsive layout, repeatable regression tests |

## Measurement boundaries

Floor waste is total waste divided by total production over four aligned current shifts. Stops sum overall unplanned events per machine, never hourly overlaps. The demo uses the team warning line for the recovery target and one stop per line. Any line over target drives red. Verified recovery can show green only with complete coverage and no outstanding high line. Technical and Quality keep their own identity.

The highest current shift rate selects the home chart. The chart is cumulative from UTC midnight, so its actual can differ from the shift figure. Compare reported hourly IDs, sources, totals and complete contiguous intervals. Do not interpolate missing observations. Compute closing waste from observed counts plus the last three hours' average hourly counts over remaining hours. The recovery slider reduces future waste alone, initially by 20%, without changing past reports or volume. This is a scenario, not a calibrated intervention forecast.

Quality uses the training denominator of 300 inspections per quarter-hour. Compare the last two complete hours. A rise above 1.2% prioritizes the largest positive category delta. A sustained high shift rate uses its leading category. Neither establishes cause. Keep the site calendar, targets, sample sizes, component coordinates and historical accuracy subject to validation.

## Verification and reversal

Run the equipment, reference, intake and existing coordination suites with disposable fixtures. Check a correct reading, a deviation, missing evidence, persistent defects, reviewer separation and recurrence. Private media are optional and must stay out of test captures and Git. No migration. Revert the UI commit and rebuild the prior synthetic bundle to reverse.
