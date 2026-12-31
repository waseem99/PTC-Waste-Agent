# ADR 0010 — Offline 15-minute feed and boundary rehearsal

**Status:** Proposed; WA-008/014/033/034. No release, activation or tenant access.

## Decision

- Keep the historical daily grain and filtered read-only scope unchanged. Add an isolated pure-function review for explicit synthetic/canonical interval inputs. It is not a source connector, database importer, scheduled job, API endpoint or production adapter.
- Require a declared count mode, timestamp meaning, explicit UTC offset, unit, scope and review window. Incremental rows can be start- or end-stamped; cumulative records are boundary snapshots with an independently supplied counter epoch. Neither source semantics nor epoch can be inferred.
- Deduplicate identical canonical records and reject conflicting revisions, unknown machines, off-grid timestamps, invalid counts and nonreconciling tag totals. Derive cumulative increments only from adjacent snapshots within the same epoch and identical tag schema. Refuse counter decreases. Gaps and epoch changes withhold affected intervals, with no zero-fill or interpolation. An explicit epoch and a prior boundary observation are required; no reset or wrap inference.
- Preserve source IDs, canonical record fingerprints and both endpoint fingerprints in derived intervals. Per-machine summaries use the existing weighted partial-rejection formula, with complete-window coverage required; missing and zero denominators are unavailable, not zero. The existing conservative zero-good/nonzero-reject rule is unchanged pending business confirmation.
- For MTBF, compare contiguous unplanned episodes touching vs starting in a window. An unknown left-boundary prior state withholds the starts-only count for a boundary episode. This is only a human review of proposed policies; official MTBF stays unavailable. Neither provisional stop policy, tag mapping nor sample action is activated.
- Fix default synthetic browser test selection so authenticated fixture tests run exclusively in their own isolated profiles. Align the disabled Functions container's fallback schedule with the existing 15-minute configuration. Keep poll disabled.

## Acceptance and rollback

Tests exercise both timestamp meanings/counter modes, offsets, replays, conflicting revisions, gaps, counter epochs, tag schema/count reconciliation, missing machine coverage, weighted totals, zero denominators, eight-machine full-day scale and both provisional MTBF boundary policies. Run all three local browser profiles and full regression. No migration or data changes; revert the review module, browser selection and fallback cadence with the code revision if needed.

The custom Functions image security gate remains a separate blocking issue. A prior managed-code-only study is not the target platform or release approval; repeat exact package review and obtain IT/security approval of platform ownership before any live work. No severity suppression or release gate override.

## Still required from data and platform owners

Actual source shape/timezone/timestamp semantics, 15-minute cadence, counts/units, explicit reset/wrap and correction policy, complete source snapshots/identity, scope aliases, qualifying UPDT count/boundary rules, approved code crosswalk/action library, and signed IT/business validation. The candidate module does not claim ANT compatibility.

The managed-code-only review workflow is also triggered against the stacked
filtered-scope draft base to recheck the exact proposed code package. The
previously verified disposable API/SQL fixture is not a managed-host test;
the security policy and final release hold remain unchanged.
