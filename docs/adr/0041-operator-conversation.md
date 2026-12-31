# 0041 · One operator conversation across report arrivals

Proposed for WA-024, WA-026 and WA-027. Synthetic rehearsal only.

## Decision

Keep the existing scoped team read, investigation state machine and explicit measured case workflow. The operator question field, inline replies and guided dialog use the same provisional conversation. The dialog asks one question at a time, including a bounded reading when the selected edition requires one. Pausing, undoing, changing the sample or requesting a second check never confirms a case. English and Roman Urdu inputs use a bounded grammar. Resolve a short follow-up only against its current subject. Ask for a specific observation on ambiguous input. Do not infer new procedures, free-form language understanding or equipment authority.

Show the specialists' current states each time an existing read or rehearsal frame arrives. This does not run a new background service. Display the current alert, conflicting evidence, latest outcome and next question together. Keep measured work behind its existing version and permission checks.

## Scope and retention

- Visible task data is computed per machine and role. Reuse only the current procedure edition, defect, channel, sample type and station when matching earlier outcomes. Require a comparable attested approval, reduced waste, sustained quality improvement, current reports and a completed follow-up window no later than this shift's start. A linked recurrence or referral withdraws credit. The displayed timestamp is the start of the latest qualifying report in UTC.
- On a changed snapshot, drop live selections and close any inspection dialog. Carry at most 12 earlier exchanges as expired reference within the mounted view. Do not transfer them to another machine, role, edition, unavailable line, earlier cutoff or reduced case scope. Retain at most 24 current and prior turns together. The existing local draft contains only bounded recognized observation tokens. Historical replies, free text and simulated dialogs are not added to local storage. Demo roles provide no identity assurance.
- The current snapshot remains authoritative. Replies identify the current specialist. On a new report, prioritize the selected line's next step and list other changed lines without changing focus.

## Follow-up evidence

Measured follow-ups derive from the existing case monitor. Preserve evidence references and separate waste percentages from inspection quantities. A good observation still requires independent approval. Only a closed, independently verified case with sustained improvement in both feeds may display verified status. Changed, repeated or adverse evidence requires another review. Multiple visible interventions require explicit selection for a case-specific explanation.

In Open shift, bind each response to its original machine, defect and baseline. Re-evaluate up to two subsequent windows on each read. Compare overall and defect waste rates by cross multiplication and compare inspection quantities separately. Delayed quality stays pending until recovery. Treat overlapping responses, unchanged results and deterioration as unresolved. A short final window stays pending. Even two improved simulated hours cannot prove cause or mark a case verified. Rewinding discards later conclusions.

## Reversal

No migration, service, credentials, model provider or new write path. Revert the UI and API together to the predictive review revision. Closing a rehearsal discards its session. A changed evidence key invalidates an older provisional draft. Independent review remains required before operational use.
