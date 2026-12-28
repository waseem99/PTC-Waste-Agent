# Operator conversation · synthetic acceptance

Use the isolated [operator setup](operator-team.md#setup). Keep the case list visible for comparison. Answers in the conversation must not assign, start, change or close cases.

## One inspection across typing and tapping

1. In **Operator console**, select the third line. Enter **step by step batao** or **guide me**. In the dialog choose D-A, Channel 1 and Sample A. Only the current question should be actionable. Check the three specialist states.
2. Choose **Unsure**, resume, then **On standard**. The next station should appear. Undo the observation and press Escape. The same station should remain selected in the conversation.
3. Reply **haan** or **D-A ya D-B**. The agent should request clarification without changing the observation. Try **sorry, D-B**, then **mujhe D-A nazar aa raha hai**, **yeh channel 1 hai** and **it is sample A**. Check that superseded details are removed.
4. Ask **pehle bhi hua tha?** or **what worked before?**. A fresh fixture may have no verified earlier results. A reference must match the current machine, procedure, defect, channel, sample type and station. Switching products must remove an unmatched reference.
5. Enter **yeh standard par nahi hai**, then **pichla jawab badlo**. Confirm the check returns to the same question. Re-enter the finding and use the measured handoff. An explicit saved case selection must still be required.
6. On a new report, the operator's earlier exchanges may be inspected as expired history. The old station answer cannot advance the new investigation. Changing the machine or role must not expose that thread.

## Follow an intervention

Go to **Factory demo → Open shift**, seed **109**, first machine. Start **Work with agents**, select D-A, then **Simulate D-A response**. The first follow-up should show observed improvement. Ask **kya asar hua** and **kaise pata chala?**. Check the waste change from 21.28% to 11.63% and the source references.

Observe until hour three. Delayed quality must change the outcome to pending. At hour four, open **Review follow-ups**. The recovered observations show waste rates of 21.28%, 11.63% and 8.60%, with inspection counts of 18, 8 and 6. The result remains provisional. Switch to machine four to see Quality challenge the evidence. Rewind to the earlier hour to verify that the later result disappears.

In a fresh run, simulate D-A on the first machine in both of the first two hours. Overlap should require review. Use **Discuss** to select an individual response. In guided **Successful response**, check that verified status follows the independent review. In **Returning defect**, check that a recurrence removes that status.

## Reproduce

Run `python -m pytest -q tests/test_operator_conversation.py tests/test_inquiry.py tests/test_command.py tests/test_factory_demo.py` and `bash qa/run_fleet_acceptance.sh`. Inspect operator-guide.png and operator-thread.png in the synthetic browser evidence. The tests exercise deterministic phrases and synthetic feeds. No operational evidence is implied.
