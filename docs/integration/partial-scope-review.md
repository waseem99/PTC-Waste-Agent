# Filtered partial-waste integration: internal review
**Offline only. Production NO-GO. No customer workbook, mapping, database or tenant
configuration belongs in Git or CI.**

1. Create a new empty offline SQLite database and migrate to 0008. Insert exactly
   four explicit approved canonical equipment IDs for the demo, with no seed/demo facts.
   An explicitly isolated scale review can use a bounded configured set (1–64), once
   the actual aliases and source coverage are confirmed.
2. From the existing closed checksum-pinned native review store, call the existing
   `import_review(..., offline_partial_scope=True)` library function with the
   explicit source alias→canonical equipment mapping. For a scale-review replica,
   explicitly pass `partial_scope_mode="scale-review"`; the default demo requires four. It removes all other equipment
   and legacy catalogue collections before validation/insertion. A second identical
   import must replay without new facts. Keep source snapshots immutable. This flag
   is only accepted in synthetic/SQLite review, not the private Azure ingestion CLI.
3. Use `stage_filtered_catalogue`, `stage_actions` and `review_package(..., selection=selection)` from
   `backend.ingestion.action_review` with reviewed sheet names/header positions and
   exact scoped machine aliases. Obtain distinct machine/reject-tag pairs from the
   scoped evidence. Output `master-review.json` outside the working tree using
   `save_private`; count-only receipt plus human mapping queue. Treat exact matches
   as evidence of matching tags only; never infer a catalogue code or approve an action.
   Reconcile the saved simple category filter against visible catalogue rows; exclude
   all non-selected codes from action eligibility (reference catalogue remains intact).
   `review_mapping_candidate` accepts a known observed pair and only selected codes;
   its output is pending SME review, not executable. Do not count every unclassified
   tag as an action requirement. Sample actions remain demo-only.
4. Store a private JSON profile with fields `version=partial-scope-review-v2`,
   `equipment_ids` (four for demo), `scope_mode` (demo or scale-review),
   `expansion_candidates` (unconfirmed names only, never grants), `poll_minutes=15`, `count_mode=pending`,
   `updt_policy=pending` and `library_sha256` (master-review.json digest).
   The legacy v1 profile stays readable with no eligible codes.
   Keep the sidecar beside this file. Load via `load_profile` with the profile hash.
   An authenticated **offline** application accepts `create_app(..., partial_scope=profile)`;
   optional environment references `PARTIAL_SCOPE_REVIEW_CONFIG` and
   `PARTIAL_SCOPE_REVIEW_SHA256` are review-only. Use an isolated private local identity
   fixture or an authorized test identity, never a maker/shared connection.
5. Check manager/operator/outsider reads and equipment enumeration, deny legacy
   paths and POST, no draft text in the model-facing native response. Dashboard
   displays historical grain, independent hourly waste and 15-minute quality update contracts, formula and clearly
   provisional observed UPDT episode candidate where coverage supports it.
   Only the human dashboard shows reference/eligible counts, sample counts and
   unclassified tag counts plus configured scope and candidate expansion count.
6. Generate a placeholder maker bundle:
   `python -m backend.microsoft.copilot_bundle --profile partial-scope --output /tmp/partial-scope-review`.
   This provides only ReadNativeWasteEvidence; no legacy KPI, guidance, queue or
   action. The topic blueprint is not an executable Studio solution.
7. Run `python -m pytest -q tests/test_partial_scope_review.py tests/test_filtered_scope_review.py tests/test_p1_copilot_bundle.py`,
   Foundation CI and actual private-tenant UAT after approval.

## Acceptance items still blocked
- Confirm full production equipment set/aliases; proposed expansion candidates are
  not activated and may represent replacements rather than additional machines.
- Approved scoped machine alias/tag→catalogue mapping (combined tags may map to
  multiple defect codes); no automatic mapping. Separate machine/channel-specific
  action/SOP approval, triggers/targets and verification windows. Missing draft
  coverage remains an escalation, not inferred advice.
- Actual hourly waste and 15-minute quality feed shapes, source IDs,
  correction/replay handling, count units, timezone and interval cutoffs. The
  proposed incremental normalization function does not start polling or write data.
- Default-stop eligibility and source mapping still need validation. Official MTBF
  remains null. Count one continuous stop once per overlapping hour and once for
  the full range. Use actual state intervals, never inferred hourly data from daily totals.
- Verified identity/network/SharePoint/Copilot Studio tenant and exact-image security,
  real data/history coverage and signed IT/business acceptance. No active native action,
  target, forecast or quality-event claim. No production import or deployment.

## Confirmed hourly partial-waste review

Use the v3 profile below with `count_mode=incremental`, waste=60, quality=15,
states=null and the existing 15-minute dispatcher. In the mixed feed, set
`waste.count_mode=incremental` and `waste.timestamp_position=range`.
The outer start and end define expected coverage. Every waste record must provide
its own start and end, equipment_id, source_id, good, partial and tags. Use ISO
timestamps with explicit offsets. The existing revision envelope starts at 1
with a null predecessor. Supply the entire chain for each corrected hour.
Recompute the feed and profile digests after changes.

For a workbook matching the existing mapped waste layout, call
`backend.ingestion.native_review.hourly_waste_rows` with the workbook bytes,
source item (including expected UTC boundaries), layout, reviewed time zone,
unit, revision and previous_revision. The configured period cell and separator
must identify both timestamps. The adapter returns revision envelopes and warnings.
Review warnings and combine envelopes in the sidecar before loading the profile.
The daily staging path remains separate. See the synthetic workbook test in
`tests/test_native_review.py` and [ADR 0013](../adr/0013-incremental-waste-ranges.md).
Actual export fields, offset and revision identifiers still need verification.

## Pre-clarification feed rehearsal
Use `backend.ingestion.interval_review.review_feed` locally with synthetic or
explicitly authorized isolated records, an explicit `count_mode`,
`timestamp_position`, offset-aware aligned `start` and `end`, and unit.
The review returns interval lineage, missing/accepted interval counts and totals
only for complete machine windows. Cumulative input requires independently
identified epochs and adjacent boundary snapshots; it never guesses a reset,
bridges a gap, or changes the historical database. `review_mtbf_policy`
selects overlap counts and retains start-only diagnostics. Official MTBF remains null.
All results are review-only; no API, Functions binding, production writer or
client data fetch uses these review helpers. See ADR 0010.

Canonical record fields: `equipment_id`, offset-aware `timestamp`, integer
`good`, integer `partial`, `tags` (tag-to-integer-count object summing to
partial), and `source_id`. Cumulative records additionally require
`counter_epoch`, provided by the source mapping. Use the actual same-unit
scope and approved window bounds. Example (invented values only):

```python
from backend.ingestion.partial_scope import PartialScope
from backend.ingestion.interval_review import review_feed
scope = PartialScope(frozenset({"DEMO-01", "DEMO-02", "DEMO-03", "DEMO-04"}))
result = review_feed(
    [{"equipment_id": "DEMO-01", "timestamp": "2025-01-01T00:00:00Z",
      "good": 100, "partial": 5, "tags": {"sample": 5}, "source_id": "example"}],
    scope, count_mode="incremental", timestamp_position="start",
    start="2025-01-01T00:00:00Z", end="2025-01-01T00:15:00Z",
    unit="synthetic-count",
)
assert result["equipment"]["DEMO-01"]["totals"]["partial_rate"] == "4.761905"
assert not result["scope_complete"] and not result["production_eligible"]
```

For end-stamped data, declare `timestamp_position="end"` and supply the end
boundary, not the start. For cumulative snapshots use `count_mode="cumulative"`
and `timestamp_position="snapshot"`; include both boundary observations and
a source-confirmed epoch. Never set a mode by detecting a numerical pattern.
A failed review requires explicit corrected source evidence, not overwriting
a prior accepted history. Outputs must remain in the isolated review environment.


## Confirmed separate source clocks

The prior single-feed rehearsal is superseded for new reviews. The dispatcher
still checks every 15 minutes, but only due sources run. Waste defaults to 60
minutes and quality to 15 minutes. Machine state cadence is not confirmed.
A synthetic-only runner accepts separate fixture directories via
`CONNECTOR_CADENCE_FIXTURES` (JSON object keyed by waste, quality, states)
and optional `CONNECTOR_SOURCE_CADENCES` with exact keys waste=60, quality=15,
states=null. Each fixture manifest must represent one source kind. No live
connector API accepts this configuration; leave timers disabled.

For the offline v3 scope profile, copy the v2 fields, set `count_mode=incremental`, change version to
`partial-scope-review-v3`, add `source_cadences` with those three keys and
`feed_review_sha256` (null if unavailable, otherwise SHA-256 of the private
sibling feed-review.json). The sidecar is a `mixed-source-review-v1` object
with waste and quality keys, either nullable. Waste declares start/end,
count_mode, timestamp_position, unit and rows. Quality declares start/end
and batches. Each row or batch is wrapped in revision, previous_revision
(null for revision 1) and record. Quality records contain equipment_id,
start/end, source_id and events with event_id, observed_at, defect_code,
count. Explicit empty batches mean no reported occurrences; missing batches
mean unknown. See ADR 0011 and synthetic tests for reproducible examples.
This canonical shape is a proposed adapter boundary, not a statement about
actual source columns or time-zone conventions. The legacy pending profile is for earlier rehearsals only.

Run targeted tests:
`python -m pytest -q tests/test_source_cadence.py tests/test_mixed_feed_review.py tests/test_scheduled_source_review.py tests/test_partial_scope_review.py`.
Use the native partial-scope browser suite and Foundation CI for regression.
Production remains NO-GO until actual source reconciliation, IT access,
approved mappings, reviewed SOPs, default-stop classification and UAT/approval.
