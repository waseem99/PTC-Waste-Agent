# 0027 · Guided investigation in synthetic operator mode

Proposed for WA-026. Extends [scoped decisions](0026-scoped-decisions.md). A repeatable fixture and a revision diff let reviewers rehearse additions and revisions while business content changes.

## Separate the data paths

1. Keep the seven-sheet offline reader separate from both the earlier draft catalogue and the operational feed. A reference count can be repeated across machine rows. Count it once per equipment type, channel and tag, reject conflicting repeats and never use it as a measured line rate. Keep stable IDs, source hash and sheet row references. Every imported item is a draft regardless of supplied status.
2. The synthetic UI uses an invented workbook. It checks for training markers in the browser to reduce selection errors. The server validates the archive, all sheets and the training vocabulary separately. The server retains the scoped paths, checksum and stable-key changes. No private workbook belongs on this route. Reviewer approval and manager publication are distinct audited operations. The personas simulate separation of duties, with no identity assurance.
3. Studio endpoints exist on the demo router only. Mutations require the existing write switch, header and allowed origin. Use the current case version, latest conversation step and server-side actor scope. Keep the pinned version during later publications. Withdrawn versions stop the affected guidance, including pending verification. Refer the case for human disposition. A new publication can be used for new investigations.

## Operator decisions

Use reconciled production and waste totals for the briefing. Do not rank an incomplete fleet. Flag upward spikes with the existing six-hour baseline. Keep the selected line, the measured case interval and all-date outcome history explicitly labelled. Voice is optional. Only request local recognition and local English voices. Commands can navigate and explain information. A transcript needs a separate send. There is no microphone upload, external generation, machine control or automatic case mutation.

Rank allowed hypotheses by the number of matching co-observations and declared event signals, then by reviewed improvements in the same equipment, tag, channel, sample SKU and library edition. Use checklist order for ties. This is a review order, never a probability or a diagnosis. Require a physical check before recording support. A referral halts the path. Escalation remains an explicit case command.

For a linked case, check the first two consecutive comparable follow-up periods. Require the original baseline, a passing target, lower waste and tag rates, no other measured tag-rate rise and independent attestation of quality and matching sample context. Repeat measurement checks at approval. Missing evidence blocks a positive decision. Channel, SKU and quality attestations are manual. This two-period rule is provisional. Existing cases without a linked session retain their previous policy.

The eight hourly projections compare an expanding historical trend with last-rate persistence at each horizon. Show errors and sample sizes. Require five comparisons and a lower mean absolute error before choosing trend. A percentage reduction is illustrative at constant output. No claim of prevented waste, mass saved or causal effect.

## Compatibility

No schema change. Use new configuration record kinds for editions and case steps in schema 0008 and preserve existing case and audit records. For a disposable rehearsal, revert to the parent build with a fresh database or paired pre-change snapshot. Do not attach an older application to linked investigations because it cannot enforce their added checks. No change to cloud jobs, deployment, authentication or release clearance.
