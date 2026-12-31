# 0040 · Predictive review of current shift evidence

Proposed for WA-024, WA-026 and WA-027. Synthetic only.

## Forecast selection

Keep the three-hour pace projection as an explicit reference for existing crossing times, queue priority and proportional what-if scenarios. The headline and dashed guide use the selected shift-end estimate. The guide connects the latest measured cumulative rate to the endpoint. It does not predict intermediate readings. No projection before three complete reports, on incomplete windows or after shift end.

For ordinary operator sessions, guided exercises and lines with a simulated intervention, compare rolling one-step errors of the flat and recent-pace projections at earlier origins in this shift. Choose flat only for a strictly smaller mean error. Default to pace with limited evidence and withhold an interval. A one-hour comparison cannot calibrate an entire shift. Never transfer results from the randomized exercise to these lines.

For untreated Open shift lines use independent, deterministic populations outside the interactive seed range. Each row below starts a separate sequence of consecutive seeds.

| First seed | Shifts | Purpose |
| --- | ---: | --- |
| 1100001 | 512 | Fit a peer estimate per line and elapsed-hour pattern |
| 1200001 | 160 | Choose the lowest shift-end mean absolute error per line and horizon |
| 1300001 | 160 | Calibrate the selected method on separate outcomes |
| 1400001 | 512 | Estimate paired response differences in the exercise |

Match the observed prefix on whether each hourly waste count reached seven units. This bin is specific to the generator. Combine the observed sums of waste and production with the matching group's mean remaining quantities, then divide. No current-shift future count or latent defect enters the decision. Compare this estimate against flat and recent pace. Fall back to flat on an unseen pattern. For each line and forecast origin take the 145th smallest of 160 absolute calibration errors. Clip the symmetric interval to 0–100%. The 90% coverage target applies to comparable simulated trials. Individual cases and new populations can differ.

## Review decisions

- A projected critical crossing starts a watch. Flag a stronger review if the forecast less half the calibrated margin still reaches the critical threshold. This is an illustrative sensitivity trade-off, not a probability or an approved alarm policy. An actual breach remains visible regardless of either forecast. Report raw and margin-adjusted mistakes separately.
- On every read, evaluate each line before operator input. Compare shift leaders with same-hour waste and inspection signals. Display challenges, tied candidates, missing observations and the next evidence request. Hold station advice on disagreement. Point pending work back to its case. The existing independent confirmation and scoped, versioned write workflows are unchanged.
- For eligible leaders, compare acting now with waiting one hour at an illustrative 20% reduction in the last one to three hours' mean tag count. Limit the horizon to two remaining hours. Keep overlapping tags separate. Production cost is unknown outside Open shift.
- In the simulator compare a single response with observation on otherwise identical generated shifts. Group by equipment, elapsed hour, tag and current waste bin. Require a same-hour shared leader and an available quality report in the archive. These are simulated counterfactuals, independent of whether a historical operator would have selected that action. Require at least 12 paired trials. Count unchanged outcomes in the mean. Prefer the greatest next-hour reduction only when every eligible choice has paired support. Otherwise order by the illustrative comparison. Keep ties visible. Retire the paired estimate for a treated line. The exercise charges four production units for a response.
- Once the operator confirms a tag, channel and sample type, use only the matching procedure edition and scoped verified improvement counts. Keep referred steps out of the proposed path. Show provisional exclusions and recalculate the next check as the operator corrects observations. No station or root cause can be confirmed by a forecast.

## Limits and reversal

Reference tables are bounded, process-local and initialized on demand under a lock. No request-supplied training sets, remote provider, external storage, operational cases or real equipment controls. Repeated observations within a shift are correlated. Training and evaluation share one generator, which limits interpretation even with fresh seeds. The regression set informed the choice of review margin. Evaluate a separate set before drawing conclusions.

No migrations. Revert the paired API and UI changes to the previous open-shift revision and restart the process to clear synthetic reference tables. Prior provisional conversation keys may expire when the assessment changes.
