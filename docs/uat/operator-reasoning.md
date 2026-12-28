# Operator reasoning acceptance

Use [the training setup](operator-studio.md) with disposable data only. Record build, profile, applied UTC window and line. The test for changing priority intercepts browser reads with an invented ledger, leaving the database untouched.

| Check | Operator exercise | Expected evidence |
| --- | --- | --- |
| OR01 | Compare “What are my top losses?” with “What needs attention?” | Full-window quantities and recent rate movements remain distinct. Only comparable lines can support a fleet ranking. |
| OR02 | On the changing ledger, open the rise signal, ask “Evidence”, then “Yes”. | The leading line rises from 5% to 7.5% on 600 later units, or 15 extra units at the earlier rate. Check the source interval. Technical review retains the line. |
| OR03 | Ask to investigate two lines, say “Yes”, then select one. Ask “What about line four?” | An ambiguous handoff requires a line choice. No case details cross lines. |
| OR04 | Ask whether the rate is 99% and why a declining line increased. | The answer corrects the premise with the measured numerator and denominator or reports insufficient coverage. |
| OR05 | Inspect another station with a mouse or keyboard. Resume a saved case and ask “Why this check?” | Exploration leaves the selected tag and case unchanged. The answer uses current case evidence and labels the hypothesis. |
| OR06 | Exclude a candidate. Change the reported event and provide a training reference. Reassess. | The next check is ranked again without reintroducing exclusions. Review the evidence trail. A question alone records nothing. |
| OR07 | Ask for savings before review. Verify the two-period case from OS06 and inspect Log and CSV. | Estimates only appear for eligible cases and are labelled as units. Recurrence is flagged. No unverified financial or weight conversion. |
| OR08 | Stage competing revisions, publish one and attempt to approve the other. Remove a mapping link. | The older base is blocked. Removals need explicit review. Every training path has a check count. |
| OR09 | Turn on voice follow-ups, send the transcript and interrupt the reply. Hide the window. | Reviewable text, no automatic submission. Recognition stops on interruption. Test the fallback without on-device support. |
| OR10 | Simulate a malformed model reply, timeout or request to override a decision. | No invented values or model-selected mutations. The local fallback remains available. |
| OR11 | Change an input report during a conversation and advance the browser clock one minute. | A refresh notice holds further questions. Refresh starts a new conversation on the revised snapshot. |
| OR12 | Adjust the eight-hour reduction. Inspect projected and scenario units, error and sample count. | Fixed hourly output is labelled. A gap prevents projection. The scenario never enters the reviewed log. |

Automated coverage is in `frontend/e2e/reasoning.ts`, `frontend/e2e/studio.ts` and `tests/test_operator_library.py`. Run `bash qa/run_fleet_acceptance.sh` and `python -m pytest -q tests/test_operator_library.py tests/test_agents.py tests/test_quality_admin.py`. Device speech, authoritative thresholds, mapped procedures and live source reconciliation require separate acceptance.
