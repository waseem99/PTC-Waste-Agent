# 0042 · Compare strategies on paired synthetic shifts

Proposed for WA-024, WA-026 and WA-027.

## Scope

The Strategy lab runs four deterministic policies in a separate eight-hour exercise. The same number in Open shift selects a different scenario family. Do not combine their scores. Reuse the hourly assessment and eligible action routes. Disable the single-fault comparison archive for these compound events. The lab is a read-only simulation with no model call, machine access, saved case or permission change. Only the SQLite demo router exposes the two reads. The authenticated sandbox omits them.

## Experimental controls

A seed fixes lines, event intervals, defect codes, severity, response effectiveness, one inspection delay, measurement noise, label errors and conflicting samples. Each shift includes two distinct defects on one line, a shared defect on two lines, a recurrence after a gap and isolated intermittent spikes. Each generated unit belongs to one waste category. Inspection counts are independent observations and never increase waste totals.

The generator uses separate random streams for each hour and line. A response costs four output units in the next hour. For up to two following hours it may reduce that same active defect by 0%, 40%, 60% or 80%. Repeated responses do not stack or cross into a later occurrence. A simulation chooses at most one supported response per report. Missing quality holds all responses. A late report enters subsequent decisions only after recovery. The old decision stays unchanged. No action is possible at hour eight.

The policy receives only report history, prior choices and eligible options. An elevated signal requires at least five waste units and four inspection observations for that defect in the latest hour. These invented cutoffs are local to this exercise. Detection is a candidate for review. A response additionally requires an approved synthetic route, aligned leaders and a passing evidence check. Shared signals indicate co-occurrence only. Equal ranks use stable machine and tag order.

| Policy | Detection | Simulated response |
| --- | --- | --- |
| Observe | All signals | None |
| Immediate | All signals | Largest eligible current count |
| Sustained | Same signal in two consecutive reports | Largest eligible current count, two subsequent reports held on the same line |
| Coordinated | Consecutive, returning, shared or at least ten waste units | Withhold returns after isolated spikes until corroborated again. Prioritize shared, then returning, then larger counts. Same two-report pause |

## Evaluation

The evaluator matches each hidden machine and defect episode to its first diagnosis within that interval. Diagnosis latency starts at episode onset and ends at receipt of the matching report. The minimum is one hour. Report misses separately. When no incident is detected the mean is undefined. Count false signals per machine, defect and report. The evaluator sees all events only for retrospective scoring.

An unnecessary response lacks a matching fault continuing into the next hour. Ineffective responses include unnecessary actions plus those with no marginal waste reduction. For marginal effect remove only that action and replay the next two reports with all other decisions fixed. Overlaps disallow adding marginal effects. Instead subtract total observed waste from the observation-only total. Compare output separately and calculate rates from summed counts. All effects are simulated units. No financial savings or operational guarantees follow.

The first reference suite uses seeds 810001–810064, separate from the single-fault archive, earlier benchmarks and development runs. Policy changes must retain this regression set. Use a fresh disjoint set for new comparative claims. The suite is cached once per process under a lock. No user-controlled batch size. Direct replays accept one bounded seed. Benchmark regression tests also inject quiet shifts, a pulse during a delay and a last-hour onset outside the generated schedule.

## Reversal

Revert the paired lab UI, reads and tests together. No migration, credentials, retained data or infrastructure changes. Existing Open shift behavior uses its original archive by default. Revalidate the rules, timing and assumptions against approved evidence separately before any operational use.
