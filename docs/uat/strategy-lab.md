# Strategy lab · synthetic QA

Open **Operator console → Factory demo → Open shift**. Simulate a D-A response on the first machine at seed 109. At hour two open **Strategy lab**. This exercise starts new simulated shifts using the selected seed. It keeps manual Open shift separate.

## Investigate one shift

1. At seed **109**, select **Coordinated**. Expect 373 waste units from 3,806 produced, 9.80% waste. Against observation alone, this avoids 39 simulated waste units and loses 24 production units. Seven of nine incidents were detected.
2. Select hour two. D-A spans multiple lines. Machine four also shows D-B. Open the hourly evidence to inspect each count and reference.
3. Hour four must show missing quality and no response. At hour five inspect the recovered hour-four counts. Return to hour four and confirm they were unavailable then. At hour seven inspect the intermittent signal.
4. Play and pause the replay. Expand the after-shift audit. Select a missed incident to revisit its onset. Check that changing strategy updates the timeline. **Back to open shift** must restore the original hour and response.
5. Select **Reserved shifts**. Replay seed **810008** from the examples. Confirm two misses for Coordinated. Check a new scenario, invalid seed handling and retry after a failed request. No write or model calls are expected.

## Reserved baseline · paired-v1

Each policy saw 64 paired shifts with 581 distinct synthetic episodes. The time column is the mean for detected episodes only. Lost output and avoided waste are separate counts relative to observation.

| Policy | Misses | Detection hours | Responses | Unnecessary | No added benefit | Avoided waste | Lost output | Waste rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Observe | 49 | 1.173 | 0 | 0 | 0 | 0 | 0 | 8.5770% |
| Immediate | 49 | 1.175 | 329 | 114 | 173 | 1,762 | 1,316 | 7.9021% |
| Sustained | 247 | 2.272 | 188 | 52 | 84 | 939 | 752 | 8.2199% |
| Coordinated | 58 | 1.216 | 273 | 75 | 118 | 1,701 | 1,092 | 7.9198% |

Immediate avoided the most waste in this suite. Coordinated used 56 fewer responses and retained 224 more production units while missing nine additional incidents. The exercise assigns no financial value to either measure. No strategy has operational approval.

Run `python -m backend.agents.strategy_lab` to reproduce the aggregate. Run `python -m pytest -q tests/test_strategy_lab.py tests/test_open_shift.py` for the acceptance checks and `bash qa/run_fleet_acceptance.sh` for the browser profiles. Review strategy-comparison.png and strategy-mobile.png in the synthetic browser artifact. See [decision 0042](../adr/0042-strategy-lab.md).
