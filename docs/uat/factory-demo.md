# Factory demo · presenter guide

Use the [local synthetic setup](operator-team.md#setup) with the paired UI and API. Read-only mode works. In the operator console choose **Factory demo** or enter **open factory demo**. The four machine names follow the console. The reports, cases and roles inside this window are simulated separately. Explain this before starting.

## Guided walkthrough

| What to show | What to look for |
| --- | --- |
| Choose **Successful response**, set **1s / hour** and press **Play**. | The first two reports establish a baseline. At 13:00 UTC the clock pauses for machine 3. Compare 16 waste units out of 122 in the last hour (13.11%) with 21 out of 374 in the shift (5.62%). The dashed line projects the shift end under recent conditions. |
| Ask **Which machine first?** and **What if we wait?** | Read the Waste, Quality and Technical handoffs. Quality also saw D-A. This supports an inspection. It does not establish cause. The guided case stays on machine 3 even when another briefing is selected. |
| Select **Unsure**. Then **Recheck sample**, **Confirm sample A1** and **Record simulated intervention**. | The presenter acts out a training sample check. The activity log adds the assignment, inspection, evidence and action at the same hour. No machine adjustment occurs. |
| Choose **Next hour** twice. | First observe 2 / 126 (1.59%). One report is insufficient. Then observe 3 / 125 (2.40%) and lower inspection counts. Improvement still requires review. |
| Choose **Simulate independent approval** and ask **Did it work?** | The verified indication belongs to this case. A shift warning may remain because the earlier spike still counts. Expand **Report sources and activity** to see the latest receipt IDs and earlier decisions. |
| Resume **Play** to hour eight. | Compare waste across 32 line reports. Ask **Team handover** and check the next priority. Use **Reset demo** for another audience. |

## Alternate outcomes

- **Failed response** follows the same inspection. The first report remains above target. Advance to the second report and choose **Escalate simulated case**. Approval must never appear.
- **Returning defect** follows the successful path until hour seven. A new breach removes the green result and prompts reassessment. The earlier review stays in the log.
- **Continuous day** repeats three eight-hour shifts. Select **Play** to watch the elevated line change across shifts. The summary uses only the current shift. After hour 24 the story restarts. No human steps run in this mode.

Playback pauses for guided decisions, a hidden tab, a selected machine or an agent question. After a report error use **Retry report**. No hour should be skipped. The speed is the delay between reports plus the time needed to compute them. Reset or Escape only affects the local presentation.

## Verification

Run the following in the development environment.

```sh
python -m pytest -q tests/test_factory_demo.py tests/test_microsoft.py::test_verified_sandbox_enforces_role_scope_and_owner
bash qa/run_fleet_acceptance.sh
```

Review the synthetic browser evidence under screenshots/factory-demo-*.png. Compare the underlying QA case history before and after playback. The [decision record](../adr/0037-factory-demo.md) describes the boundaries and training assumptions.
