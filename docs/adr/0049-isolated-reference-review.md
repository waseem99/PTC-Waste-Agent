# 0049 · Isolated reference review

WA-026 / WA-027 · Development only. Private acceptance is outstanding.

The demo can switch personas. It must never own reference content or authorize review.
Keep its existing workbook contract and its training graph intact. A separate service
allows named reviewers to simulate one supplied path at a time, in a separate ledger.
No inventory, source names, customer examples, signatures, screenshots or runtime
configuration belong in the repository. Never use this service for machine operations.

## Boundary and startup

Start the factory backend.reference.service:start with Uvicorn in a separate
non-root container, with no model settings or demo volume. REVIEW_DIR points at
a restricted writable directory containing settings.json. Provide policy (machine
allowlist and exact normalized component aliases), a high-entropy random gate,
one HTTPS origin and a people map from authenticated names to distinct operator
identifiers. Load an initial.xlsx once on an empty ledger. A successful first
import consumes the staging file. The source owner retains the original privately.
The directory contains sensitive data including SQLite history and must remain private.

Bind only to a local interface. Restrict the gateway location to the approved host
and named users. Replace identity and gate headers at the proxy. Suppress forwarded
authorization. Never derive authorization from UI persona, query string or body.
Do not enable debug logging. Disable response caching and request/response spooling.
The ordinary router reports availability as false and exposes no reference records.
Use same-origin requests only. The separate question endpoint accepts no tool calls,
sends no prompts to external models and has no write capability.

## Acceptance map

| Item | Reproducible behaviour |
|---|---|
| 1 | Accept one bounded eight-field worksheet. Reject unsupported formulas, archives, external relationships, extra columns and unknown machines. Only reconstruct a literal ID or previous row plus one. |
| 2 | Retain source row and identifier, map explicit aliases, group equivalent checks, flag duplicates and asymmetric channels without auto-correcting them. |
| 3 | Require exact equipment, channel and family. Changing channel never inherits the opposite channel's checks. |
| 4 | Named users see Action library in Agent home. Select a family explicitly, independent of synthetic defect labels. |
| 5 | Start at the strongest comparable rehearsal history then source order. Eliminate checks on a conforming observation. Hold uncertainty, exhaust alternatives or escalate recurrence. |
| 6 | Scope spoken and typed private questions to a pinned case. Return source ID, possible cause, standard, inspection, alternative, status or unapproved reference for review. |
| 7 | Evaluate inclusive ranges, paired readings, elapsed service intervals, visual checks and single targets. A target never implies a tolerance. |
| 8 | Unsupported questions, missing observations and unknown standards have no operational fallback. |
| 9 | Render an illustrated component index from the selected machine. This is not an engineering layout. |
| 10 | Generate one prompt per inspection using the standard type and selected source row. |
| 11 | Collect the stated units and display a separate check history. Distinguish unknown, due and deviation. |
| 12 | Waste, quality and technical panels share case, revision, evidence and escalation state. |
| 13 | Compare production-weighted waste rates and sampled defect rates separately in each follow-up with the baseline. Hold missing evidence. Require independent confirmation. Reopen review on recurrence. |
| 14 | Only independently verified rehearsals influence ranking within the same machine, family, channel, action and revision. Revoke credit on recurrence. |
| 15 | Stage a replacement, compare changed IDs and source details, then accept or reject as a different named person. Pin existing cases. No operational publication. |
| 16 | Show completed, pending and recurring simulations by component. Only completed simulations enter the effectiveness denominator. |
| 17 | Exercise each supplied machine/row path and test closed, missing and failed observation scenarios. |
| 18 | The benchmark reports deterministic scope, retrieval, refusal and decision checks. It does not measure plant accuracy or open-ended model performance. |

## Verification and rollback

Run pytest on tests/test_scoped_reference.py. Build frontend and run
`bash qa/run_reference.sh` in a disposable local environment with Chromium installed.
The loopback fixture emulates two principals using invented data. Never deploy this
fixture. See [synthetic screenshots](../uat/reference-review.jpg).
Disable the dedicated location and service, preserve the private volume, and
restore the previous UI/API pair to roll back. No demo schema migration.

Required for operational integration: authenticated production roles, exact reject
codes and mappings, site procedures, channel exceptions, tolerances, layout and
priority confirmation, genuine comparable follow-up reports and independent site
approval. A rehearsal result cannot close a plant case.
