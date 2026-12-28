# Synthetic adaptive review

Use a fresh disposable synthetic profile only. Record commit, applied interval, persona and evidence references. Do not import a private procedure or real report.

1. In operator mode ask “Could you show me the waste rate and output for line three?” Check 5.5% and 2,000 in the standard 16-hour fixture. Ask “same for machine one” and “previous line again”. Verify values and machine names against their source rows. Try “مشین ۳ کی پیداوار اور بندشیں” and “machine teen ka waste rate aur paidawar batao”. Repeat the English flow in the assistant.
2. Ask for two lines and two measures in one request. Confirm the clarification. Try an unknown number, a contradictory claim, a mixed write request and an incomplete line. Clear the conversation. Verify no command is sent.
3. Ask “What should we check first?” Compare the latest available receipt times against the selected dates. Inspect all four report lists and scoped open cases. A revision must prompt reassessment. A missing or unaligned line must withhold fleet priority. The historical fixture intentionally has unequal coverage.
4. Follow the [continuous investigation](investigation-loop.md) exercise. Compare “Why this check”, “Similar cases” and “What if this fails” with the recorded branch, comparison requirements and evidence timeline. A new event may reorder remaining hypotheses. A changed baseline must block support or exclusion and recording the case action. Confirm a withdrawn procedure or out-of-band reading never advances from chat.
5. Confirm two flagged comparable examples suggest a library review. Compare with a single flag and with a different SKU, edition, channel, line and owner. Verify no procedure updates or case approvals occur.

Run `python -m pytest -q tests/test_adaptive.py tests/test_operator_library.py tests/test_investigation_matrix.py tests/test_shift_supervisor.py` and `bash qa/run_fleet_acceptance.sh`. The browser suite records adaptive-chat.png, adaptive-fleet.png and adaptive-results.json. The local fleet profile also records adaptive-four-mobile.png.

The benchmark varies three language sets, six phrasings each, four lines and fifteen measure pairs. It checks the two field values, a line change and a return. The previous single-intent classifier is measured for whether it returned any label. That statistic cannot establish correctness or improvement in field accuracy. The interactive checks exercise both entry points separately.

With an approved synthetic loopback provider configured as in [0029](../adr/0029-shift-supervisor.md), run `APP_MODE=synthetic python -m qa.check_local_ranking`. The profile tests 32 flag combinations twice with reversed tool order. Inspect valid and preferred selections and stable pairs separately. Without configuration it withholds evaluation. Simulated responses are contract checks only.
