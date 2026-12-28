# 0026 · Operator questions and bounded decisions

WA-024 extends [decision 0025](0025-review-plans.md). Reproduce scope errors on a known ledger, reuse the existing report and analysis tools, then test against a different ledger and three disposable profiles. Keep questions and evidence synthetic.

## Interpretation

- Resolve shorthand only against unique equipment code suffixes. Use explicit groups, the leading tie set or a supported previous comparison for follow-ups. Re-read evidence. A share uses factory waste as denominator. A rate uses production. Do not attribute a single winner to a tie.
- Optional on-device classification may return one allowlisted read intent compatible with the question. Reject extra fields, repeated keys, unrelated or conflicting responses. Local routing is the fallback. No generated numbers, model-selected URLs, new writes, external inference or tenant access.
- For an exclusion scenario remove the named machines' production and waste over the entire interval. Show lost output and assume no transfers. Separately, hold production constant for waste reduction scenarios. Apply the existing strict or inclusive goal in whole units, then round each cap down independently. With equal availability and a single upper bound on machine count, the largest capacities give the maximum possible reduction for any fixed count. The first feasible prefix is a minimum count. One example allocation can have equally feasible alternatives.
- Investigation order uses equal rank weights for waste units, unplanned minutes and stops. Leave boundary ties for a person. A review slot means one machine to investigate. No repair-time, cost, prevention, causality or safety claim follows from that ranking.
- The Factory summary computes the latest UTC day within the displayed range. Require reconciled whole reports and positive production. Label a partial day, never apportion a crossing report. Review alerts use the applied period for stops and hourly signals, and explicitly label all-date linked recurrence counts. Defaults are two stops, one linked recurrence, and a rise exceeding both one percentage point and three median absolute deviations over the preceding six hours. Local settings affect this review only. No scheduled delivery or change to approved thresholds.
- Check every expected source interval against both boundaries when projecting a snapshot. A duplicated interval cannot fill a gap. Keep quality and waste independently available. Existing correction and replay rules still apply.

## Reversal and limitations

Revert this application change to restore the parent behavior. No migration, new dependency, route, permission, production configuration or infrastructure change. The language patterns cover tested expressions only. Actual source mapping, live model behavior, human acceptance and production approval remain outstanding.
