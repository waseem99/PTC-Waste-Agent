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
   displays historical grain, 15-minute intended cadence, formula and clearly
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
- Actual 15-minute feed shape, incremental vs cumulative mode, source IDs,
  correction/replay handling, count units, timezone and interval cutoffs. The
  proposed incremental normalization function does not start polling or write data.
- Exact UPDT classification and stop count source, exclusions and carrying stops
  across intervals/days plus approved worked examples. Formula code is implemented;
  official MTBF null pending count policy. No 15-minute metrics inferred from daily totals.
- Verified identity/network/SharePoint/Copilot Studio tenant and exact-image security,
  real data/history coverage and signed IT/business acceptance. No active native action,
  target, forecast or quality-event claim. No production import or deployment.
