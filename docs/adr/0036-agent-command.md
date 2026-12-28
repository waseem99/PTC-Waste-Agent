# 0036 · Coordinate the shift and the case queue

Proposed for synthetic WA-024, WA-026 and WA-027 review. Builds on [0035](0035-shift-lab.md).

## One read, two scopes

Read the four latest shift briefs, pinned procedures and visible cases in the same transaction. Keep the shift projection and the operator's saved work distinct. The original shift ranking still describes waste alone. The command recommendation considers case exceptions first, then actual critical waste, operator reminders, projected critical waste, evidence holds, verification, other shift triggers and open work. Apply the existing threshold, time and rate ordering within a critical band. Show equal priorities together. Withhold cross-machine priority if any cutoff is missing or different. Never switch an active inspection on refresh.

The visible console polls every 30 seconds and rechecks on focus, handover and saved steps. The opt-in offline advisory process also records aggregate review stages. It does not store case IDs in the shared briefing. Opening the console reconstructs the operator's queue from saved, scoped cases. Session conversation, acknowledgements and provisional answers are transient. A new session must recheck evidence and choose a saved case explicitly.

## Decisions and alerts

An exception or recurrence goes to a reviewer. An overdue observation can coexist with that referral. The reminder uses 60 elapsed minutes since the last saved investigation interaction in UTC, an illustrative setting independent of the report clock. Marking an alert seen affects only the current console. Critical and projected alerts are keyed by line, type and shift. A rising hourly rate is keyed by cutoff. Case alerts include the saved revision and status. Clear resolved keys so a returning condition can alert again. No outbound messaging.

Rank measured checks using current physical signals first. Recheck comparable, approved closures against both feeds, the latest visible case state, pinned scope and source versions. Remove historical credit for a recurrence or two failures. Do not reorder a saved queue on a read. An independent, verified closure needs two comparable follow-ups after baseline plus sustained lower inspection quantities for a green improvement label. A recorded action, unverified improvement or missing quality evidence cannot earn it.

English and Roman Urdu phrases select read-only topics or provisional observations. A revised defect clears the channel. Unknown observations pause for confirmation. The highlighted component is a hypothesis. No model, autonomous mutation, new procedure, plant control or automatic closure is involved.

## Boundaries and reversal

The demo identity selector is for local synthetic review. Validate actual report semantics, escalation policy, reminders, thresholds, permissions and language performance before operational use. No new dependency, permission, migration or infrastructure change. Stop the optional local monitor and restore the preceding paired application build. Existing observation records remain readable. Earlier advisory history can lack the optional aggregate stage counts.
