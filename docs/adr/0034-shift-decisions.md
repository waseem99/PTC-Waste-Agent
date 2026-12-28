# 0034 · Proactive shift investigations

Proposed for WA-024. Extends [0033](0033-operator-team.md) and [0032](0032-agent-operations.md). See [operator acceptance](../uat/shift-decisions.md).

## Boundary

Investigations are read-only assessments of synthetic evidence. The visible operator briefing refreshes on its existing interval or when the page becomes visible. The optional, local training monitor records the same assessment with each versioned advisory snapshot. It uses the existing service identity, scope, audit and fingerprint. No scheduler is installed. No new case, ownership change, process adjustment, inspection confirmation, attestation or closure is implied by an alert. The roles are deterministic. No inference provider is used in this path.

## Priority

On complete hourly data, compare the last two hourly waste rates within the current training shift. Any increase triggers a review, even below warning. Current or projected band crossings also trigger review. Prioritize current critical, projected critical, current warning, projected warning, then rising alone. Break ties by earliest upcoming crossing within the chosen level, then by current volume-weighted rate. Keep exact ties. Never compare different cutoffs or rank a partial fleet. A new priority is offered without switching the operator away from a draft.

## Forecast and scenarios

Use the shift and constant-pace calculation in 0033. The forecast requires three complete hours within the shift. Compare unrounded ratios at the current cutoff and each future hourly boundary up to shift end. Zero hours means the band has already been reached at the cutoff. A missing crossing is not an assurance of future performance.

Expected additional units equal the remaining hours times mean waste in the last three hours. Keep production fixed at the same projected pace. Compare a hypothetical one-fifth reduction in future waste from now versus starting one hour later. Separately model each corroborated defect by reducing only its recent hourly quantities by one fifth. Do not sum overlapping scenarios or substitute inspection quantities for waste. Omit an alternative with missing, zero-total or impossible recent tag quantities. Recompute the cumulative rate from the changed numerator and unchanged denominator. These are sensitivity examples. The effect of an actual intervention is unknown.

For each completed hour after the third, predict cumulative rate for that hour using only its predecessors. Compare mean absolute error in percentage points with carrying forward the preceding cumulative rate. Surface sample size and flag a better flat baseline. No calibrated reliability, predicted causal effect or production thresholds are claimed.

## Evidence and operator control

Compute independent leaders from waste tags and quarter-hour inspection quantities. Require at least one common leading defect observed positively in both feeds within the same hour. Missing observations, no positive evidence, disagreement, withdrawn guidance or absent mappings block station guidance. Expose the reason and request review. Rank candidate checks by shared leader status, matched hours, then reviewed pair signals, retaining published order for ties. Activate a pair only on shared hourly evidence. Hypotheses are inspection leads, never confirmed causes.

Ask about one sample and one channel in sequence. Uncertainty pauses the recommendation. A changed line snapshot resets provisional answers and suspends a stale briefing handoff. The read-only rehearsal follows the advisory order for the matching mapping and edition. The measured workflow still requires a fresh selection and uses its own case-specific ranking, physical checks, versioning and authorization. Reassessment after failure uses remaining checks from the pinned queue. Recurrence or competing quality signals require human review.

## Reversal and dependencies

No migrations, dependencies, infrastructure or permissions change. Stop the optional local monitor and pair the preceding build with its disposable fixture. Historical advisories without decisions remain readable. Real exports, operating practices, thresholds and forecast validation require separate approval and evidence.
