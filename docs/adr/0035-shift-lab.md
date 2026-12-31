# 0035 · Operator practice and evidence review

Proposed for synthetic review under WA-024, WA-026 and WA-027. Extends [shift decisions](0034-shift-decisions.md).

## Separate practice from recorded work

The console displays the state of the current interaction and shows the selected machine's conversation in memory. Keep at most 30 turns across machines. Saved investigation steps still come from authorized studio reads. A question during the initial load waits for the same request. A failed read or unknown line leaves the answer unavailable.

Practice uses eight generated hourly increments starting at 10:00 UTC, an independent training book, constant line-specific production and illustrative 4% and 5% bands. Reuse the shift evidence, forecasting and inspection calculations. Practice responses change generated inputs after the fourth hour. A delayed report suppresses metrics for that hour and rejoins at the following cutoff. The scripted recurrence returns after two better reports. No practice frame enters ingestion, ranking, case history or operational decisions.

## Learn from observed outcomes

Group visible interventions by line, defect, channel, SKU and pinned edition. Exclude withdrawn, changed and mismatched evidence. Count each intervention once. Recurrence takes precedence over failure. Reassessment or an increased inspection quantity counts as failure. A retained example needs an attested, verified closure and sustained lower inspection quantities. Keep inconclusive evidence separate. Prioritize unflagged actions by verified count then fewer failures. Display equal leaders together. Older editions remain for comparison only. Show up to five recent cases per action.

One recurrence or two failures prompt human review. This is descriptive evidence, with no causal claim or model training. Recommendations never edit a procedure, advance a physical check, close a case or change equipment. Existing independent review and versioned approval remain required.

## Resume at an accepted boundary

The opt-in local scheduler only generates fixtures. Allow a fixed alias family per report, reject conflicting published mappings and reuse transactional ingestion. Record attempt details separately from the atomic three-file receipt. Only valid contiguous receipts can advance the next hour. Compare active sources, checksums, row counts and full timeline coverage for all four machines. Block on gaps, overlaps or inconsistencies. An interrupted attempt can leave a start record. The receipt determines whether to resume or skip that hour. A visible manager or reviewer monitor refreshes every 30 seconds. The demo role selector is for rehearsal only.

## Reversal and limits

No database migration, new dependency, hosted scheduler, permission or infrastructure change. Stop the local process, unset the retrieval opt-in and use the preceding build with a fresh disposable fixture. Portal authentication, report layouts, real operating limits, production approvals and live model evaluation remain outside this rehearsal.
