# 0047 · Coordinated shift review and independent verification

WA-024 and WA-026, following [0046](0046-voice-equipment.md). Applies only to the synthetic Agent home. The main case workflow continues to own the decision record, independent review and audit.

## Decisions

- The team service supplies the shift, sample matches, alert state, case history and investigation paths. The interface reconciles the selected line with a separate read of the same shift and report identities. The named operator roles share a single evidence context. Answers about the active shift are computed locally. The existing general assistant handles broader questions using its configured planner. A handoff is a change of responsibility, with no simulated model messages or extra cloud calls.
- Show shift waste as waste divided by production. The training quality illustration uses defect quantities per 100 assumed inspections. Require matching counts and one observation per quarter. The default assumes 300 inspections every 15 minutes. This cannot establish a real reject rate or compliance. Training targets of 4% waste, 1.2% defects and one stop can be changed for the selected preview. Existing alert thresholds are separate.
- Count distinct unplanned stops overall. Each affected hour shows a crossing once. Never add hourly overlaps for the shift total. Missing coverage stays unavailable.
- Within the selected family, channel and sample, defer repeated or referred checks, prefer earlier verified outcomes, then preserve library order. A hypothesis remains provisional. Ruling out a cause updates the next recommendation. Uncertainty pauses guidance. Changing the selected evidence clears rehearsal state. Station heat colors describe practice checks only.
- Refresh the visible team view every 30 seconds. Reinvestigation takes priority over approval or intake. A verified case needs the server's independent outcome, a closed case, three unique linked report identities in order, and lower waste rates and defect quantities in both subsequent windows. Missing evidence holds the decision. Conflicts, deterioration or recurrence reopen the review prompt. Only people can submit or approve case changes through the case workflow. Rehearsal frames are isolated GET requests.
- The eight-hour comparison reuses the hourly model, cutoff, backtest and output assumptions. The reduction control illustrates a scenario. Alert thresholds, production and measured outcomes stay unchanged. The local CSV separates line summaries, selected shift detail, all-date cases, training readings and projected values. It quotes spreadsheet cells and escapes leading formula characters.

## Acceptance

Use the short four-machine synthetic seed. Run the fleet Playwright suite filtered to `coordinator|agent home`. Exercise defect and cause questions, alternative and uncertain checks, both verification outcomes, recurrence, CSV download, a crossing stop, mobile width and a machine switch. Inspect [synthetic views](../uat/shift-review.jpg). This exercise makes no shared writes. Validate actual source formats, sample denominators, limits and approved procedures separately before operational use.

No API, schema, permissions or infrastructure changes. Reverting to the prior development image restores the earlier UI and retains the database.
