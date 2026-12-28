# Adaptive agent conversation

Use [local synthetic setup](operator-team.md#setup). Open Operator mode and select machine 3. Both read-only and interactive fixtures support the advisory conversation.

1. Read the initial question and the ordered incident chips. Click **Work with agents** or enter **investigate this** in the operator question field. Check the shift rate, last hour, latest leaders and evidence status. Expand Source reports.
2. Enter **sample par D-B hai**, then **nahi D-A**, **channel 1 hai**, **sample A**. Technical should wait for each confirmation. The initial fixture highlights Inspection. Ask **yeh kyun?** and compare the evidence with the source reports.
3. Select another station on the schematic. The current step should remain Inspection. Enter **theek hai**. Check that Inspection is excluded. Ask **aur kya ho sakta hai?** and use **pichla jawab ghalat tha** to undo the exclusion. Repeat the observation, switch to another machine, then return and reload. Only matching machine, role, evidence and edition may resume.
4. Enter **pata nahi**. Continuation pauses. Enter **jaari rakho** and **standard nahi hai**. Choose **Confirm in measured case**. The case selector still requires explicit selection. Follow [operator acceptance](operator-team.md#operator-acceptance) for measured work and independent verification.
5. On a fresh check, report **damage hai**. Confirm referral. Reset the provisional check. Try an invented channel, a mixed command and an unsupported index. None should advance a valid station. For a guided edition use a training index within the displayed band. Outside the band, request supervisor review.
6. While staying on the same line, run one generated [offline report arrival](operator-team.md#offline-download-rehearsal). Keep the page visible through the 30-second refresh. Ask **kya badla?** Inspect the change notice and fresh question. A changed report, procedure or saved task invalidates the draft. Different cutoffs withhold ranking. Refresh the broader workspace if its report filter also changed.
7. Open **Factory demo**, play to the sample checkpoint and type **investigate this** into Demo question. Try the same checks. The conversation does not confirm the scripted intervention. Reset playback to discard its observations. Use the [factory walkthrough](factory-demo.md) to review failure and recurrence.

## Repeatable checks

```sh
python -m pytest -q tests/test_inquiry.py tests/test_command.py tests/test_team.py tests/test_shift_decisions.py tests/test_factory_demo.py
bash qa/run_fleet_acceptance.sh
```

The browser change test replaces a read response to exercise invalidation. The backend arrival test uses generated reports. Forecast and conflict tests use controlled hourly inputs. Review inquiry-stations.png and inquiry-mobile.png in the synthetic evidence archive. No production mapping, real incident, language model or external integration was used.
