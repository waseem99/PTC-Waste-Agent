# Predictive review · synthetic QA

Use the isolated [Open shift exercise](open-shift.md). The three specialists evaluate each line whenever a report arrives. Inspection answers stay provisional. Changing a simulated response never changes a saved case.

## Guided checks

1. Load seed **109**. Select line one and expand **Why this decision?** before sending a message. Expect a critical measurement, D-A supported by the latest hour and shift totals, and D-B as a secondary signal. Check the sample request.
2. Compare the two estimates. In 36 matched synthetic pairs, 26 improved, with a mean next-hour reduction of 5.5 waste units. Separately, the illustrative 20% scenario gives 7.2 fewer waste units over two hours versus 3.6 after waiting one hour. Simulating a response costs four units of output. These are distinct quantities. Never add them.
3. Select **Work with agents → Compare responses**. Confirm the same evidence. Try D-A, channel 1, Sample A and mark a station on standard. Check that the excluded station drops from the next check. Undo the answer. Paused or referred conversations must not offer response estimates as instructions.
4. Simulate the D-A response at hour one. Observe to hour three. Expect delayed quality and no station recommendation. The treated line has limited forecast evidence. Select line three. Its independent range remains visible. Ask **Forecast range** and match the selected endpoint with the card.
5. Observe through hour four. Select the fourth machine. Quality should challenge the ranking and Technical should withhold station advice. Verify that the previous response comparison has disappeared.
6. In **Agent benchmark**, replay the first miss. Confirm the selected third line at hour six on seed 1, projected at 4.45%. Observe to shift end for 5.47%. After hour eight the card must show the measured result without a new forecast.
7. On the regular operator screen compare the current shift's one-step errors. An uncalibrated forecast must not borrow a simulated interval. Open an existing case and check that the evidence review directs the operator to the linked work. No new assignment, action, closure or case should occur on read.

## Reproduce

Run `python -m pytest -q tests/test_predictive_review.py tests/test_open_shift.py tests/test_inquiry.py` and `bash qa/run_fleet_acceptance.sh` from the development environment. Run `python -m backend.agents.shift_benchmark` for the fixed benchmark. The original pace comparison is in forecast. The selected method and review signal are in selected.

For the independent run use `python -c 'from backend.agents.shift_benchmark import run; print(run(70001, 1024))'`.

| Synthetic observations | Fixed regression | Additional evaluation |
| --- | ---: | ---: |
| Shifts | 256 | 1,024 |
| Line forecasts at hours 3–7 | 5,120 | 20,480 |
| Mean error, recent pace (pp) | 1.9556 | 1.9636 |
| Mean error, flat rate (pp) | 1.9191 | 1.9107 |
| Mean error, selected (pp) | 0.7246 | 0.7178 |
| Inside 90% target range | 88.81% | 88.55% |
| Misses / false alerts, recent pace | 1,012 / 152 | 3,990 / 614 |
| Misses / false alerts, selected point | 102 / 329 | 335 / 1,365 |
| Misses / false alerts, stronger review | 453 / 123 | 1,873 / 475 |

Errors are absolute percentage-point differences. The peer method won each validation group. The interval fell short of target on both sets. A point-only alert missed fewer critical outcomes but raised more false alarms. The review rule trades sensitivity for fewer interruptions and retains weaker crossings on watch. The counts represent repeated predictions, not distinct incidents. These synthetic outcomes cannot establish operational performance. See [design and limitations](../adr/0040-predictive-review.md).
