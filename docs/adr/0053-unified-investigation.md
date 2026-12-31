# WA-024 · Guided shift investigation

Proposed for synthetic development review. Extends ADRs 0048–0052.

## Review checklist

| Item | Expected operator experience |
| --- | --- |
| P0.1 | Open the operator console to a single voice and text conversation. Confirm speech before sending. |
| P0.2 | Start on the priority machine when the four report windows align. Show waste, status and training target directly. |
| P0.3 | Check waste, quality coverage, leading defect and stop evidence together. Expand the handoff to see the supporting counts. |
| P0.4 | Begin technical review with the library question. Request one observation at a time. |
| P0.5 | Resolve machine, channel and family against the selected source. Ask for confirmation when mapping is missing or ambiguous. |
| P0.6 | Rank checks by independently verified history and source order. Show cause, inspection, unit and standard. Only a deviation or due service opens the completion step. |
| P0.7 | Explicit rehearsal completion records a baseline. Keep the case open and block manually selected outcomes. |
| P0.8 | Compare both rates after 15 simulated minutes. Exclude the unsuccessful component and select the next supported one, or escalate. Missing reports pause verification. |
| P0.9 | Require a second improved window and a different reviewer. Reopen on reported recurrence. |
| P1.1 | Ask for a 24-hour waste projection. Withhold estimates when any of the latest eight hours is missing or duplicated. |
| P1.2 | Contrast unresolved waste with an adjustable relative improvement. Show the difference in percentage points. |
| P1.3 | Request one line or all four. Each uses its own report window and shows its cutoff. |
| P1.4 | Highlight critical quality and open a technical investigation directly. |
| P1.5 | Request the previous 24 hours of quality. Show missing hours as gaps. Only use four aligned quarters per hour. |
| P1.6 | Ask for line status to see the latest known state and report time for each machine. |
| P2.1 | Use a dark responsive screen, reduced motion and an on-demand tool menu. |
| P2.2 | Offer highlighted equipment only for a confirmed feature label. Keep private illustrations outside source control. |
| P2.3 | Review the current conversation and time-ordered saved checks in Timeline. Reopen a rehearsal after refresh. |

## Boundaries

The existing grounded language planner handles eligible general questions. Reference questions stay on the scoped service. Chat text stays in page memory. The durable case journal stores source revision, row, observation, decision and evidence, with a separate audited event for each transition. It is available through the existing review gate. The team feed refreshes every 30 seconds while visible.

The scheduled replay uses an independent training baseline and one synthetic quarter every eight seconds. Delayed and persistent feeds are selected before starting a rehearsal. Server transactions recheck due time and ownership rules survive reloads. No plant connection, approval by model, equipment control or product release. An example from a meeting is never a source standard.

The waste scenario relaxes the production-weighted three-hour rate towards the weighted eight-hour rate with a six-hour time constant. The mean assumes equal future throughput. The second curve scales this estimate by an illustrative reduction. Neither curve measures causal improvement. Quality assumes the existing synthetic sample of 300 units per quarter. Operational forecasts, tolerances, sample denominators, clock and exact component aliases require source reconciliation.

## Verification and recovery

Build the web app. Run the scoped reference suite, then the reference, intake and equipment browser scripts on isolated fixtures. Test recovery from late reports, persistent defects, scope changes, recurrence and self-review rejection. The two new browser scenarios run in the equipment suite.

No schema migration. Upgrade the reference service and UI together using the same data mounts and access rules. Preserve the previous images. If reverting, pause new guided work and retain its journal for replay on the upgraded service. Older builds do not implement the guided clock.
