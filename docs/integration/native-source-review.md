# Native source review and staging

Review-only, generic layout mappings. This adds a separate offline adapter and
read-only analytics projection; it **does not** enable private-dev or production
activation, modify the runtime schema, or send information to Graph or Copilot.
Only invented fixtures belong in this public repository.

## Run locally

Use a restricted directory outside the clone, owned by the data custodian.
Copy authorized source files into that directory. Keep the manifest, input,
staging database, preview JSON and any actual reconciliation results private.
The local manifest is the root of all data access. Do not put those artifacts in
Git, CI, logs, screenshots, or agent prompts.

Generate an invented example for review with the unit-test fixture builder in
`tests/test_native_review.py`. Its manifest demonstrates the layout contract.
Configure these concepts for each approved native source:

- `version`: `native-review-v1`, explicit IANA timezone and production-day start hour.
- `sources`: stable logical key, relative file path, kind, expected UTC window
  for waste/states, private equipment aliases (sheet/machine or source pair).
- `layouts.waste`: required cell coordinates and exact labels, period separator,
  first tag header and bounded end row, required column mapping, optional
  independently reconciled per-tag share/rate/cumulative columns.
- `layouts.states`: data sheet, period coordinates, header row, column mapping,
  explicit category map, boolean failure flags and nonoverlapping shift calendar.
- `layouts.catalogue`: leading export metadata prefix and scalar CSV field mapping.
  Created timestamp is catalogue lineage, **not an observed quality event**.

```sh
python -m backend.ingestion.native_review --manifest /private/review/manifest.json --database /private/review/staging.sqlite
python -m backend.intelligence.native_review --database /private/review/staging.sqlite --output /private/review/preview.json
python -m unittest discover -s tests -p test_native_review.py -v
```

The CLI prints counts and diagnostic codes, never raw rows, file paths or source
identifiers. Use an approved local reviewer to investigate errors. It rejects
external workbook links/macros, unsafe paths, malformed layouts, missing/bad
rate caches, nonreconciling tag totals, bad durations, duplicate source IDs
and overlaps. Spreadsheet formulas are never executed. Required aggregate
cached values are independently reconciled against underlying counts; exporter
freshness must still be confirmed. Notes and legacy tag text are retained as
JSON data, not code or HTML. Encoding corrections require manual mapping.

The review store has a dedicated SQLite application ID and refuses existing
ordinary SQLite databases. All sources in one invocation commit atomically;
an invalid candidate leaves the previous active heads unchanged. Raw file and
mapping hashes identify revisions. Replay of an accepted revision is a no-op,
including after replacement. A changed file or mapping requires the explicit
current `previous_revision` from the restricted staging source-head table.
The native review store is not the operational Azure SQL database. The review
calendar is pinned per store; establish a new reviewed store for a change.

## Definitions and review projection

- Preserve good production, whole-machine waste and partial tag count separately.
- Provisional definition `good-plus-rejected-v1`: whole waste / (good + whole
  waste); partial count / (good + partial count). Ratios are exposed as percentage
  points, rounded to six decimals. Zero production with zero discarded units is
  unknown, not a zero percentage. Independent report rates and tag totals must
  reconcile; partial counts may legitimately exceed whole-machine rejected units
  and are not unique physical rejects.
- Pareto is a share of mapped tag counts, not whole-machine waste or an inferred
  causal attribution. Retain raw label and module; no automatic catalogue join.
- Use exact local production-day boundaries and preserve offset-aware UTC times.
  Compute elapsed time from endpoints; source minutes are checked with rounding
  tolerance. Split state durations across explicit shift windows, retain source state,
  category and flag; only show durations for a completely covered machine-day.
  A flag count is not automatically an MTBF event. MTBF remains null until the
  grouping, exclusions and boundary semantics have been approved.
- Match at explicit equipment/day granularity only. Missing sources remain null.
  No waste proration by shift; no sums of incompatible units across machines.
- Catalogue entries preserve external IDs, classifications, title and creation
  time; duplicate definitions are flagged, never silently merged. Quality event
  data, thresholds, procedures, forecasts and agent actions are not synthesized.

The read-only projection is an input contract for the next reviewed application
adapter. It emits one row per observed equipment/day, including waste and
machine subobjects or explicit null, plus per-tag Pareto and shift durations.
It does not add a route to the live app, publish data, mutate cases or run prompts.

## Operational integration gates / migration handoff

1. Confirm scope, aliases, units, report period and the exact formula version
   against source owners. Do not automatically seed unapproved master labels.
2. Migrate Azure SQL in a reviewed change to retain explicit good, whole waste,
   partial tag total, both denominators and definition version; store native
   catalogue separately from quality observations and retain raw state category,
   flag, source duration, shift calendar and full provenance. Support title
   lengths greater than the current 128-character master field.
3. Route approved normalization into the existing immutable operational source
   revisions, using original bytes hash and mapping version for provenance.
   Verify SQL migration, concurrency, retry and identical/redelivered file
   behavior. Never feed a transformed denominator into an older synthetic
   metric as though it were good production.
4. Update KPI, target decisions, Pareto, history, forecast day alignment,
   dashboard and Copilot contracts together. Keep alerting, treatment guidance,
   inferred MTBF and predictions disabled until their required definitions and
   evidence are available. Test native versus legacy synthetic metric isolation.
5. Reconcile the historical approved range; test actual authorized SharePoint
   reads, corrected reports, permissions, private network, Azure SQL and private
   Copilot actions. Human review, security image clearance and client UAT remain
   separate from passing these offline tests.

See WA-008, WA-010, WA-012, WA-014 and WA-016. No issue is closed by an offline pass.

## Follow-up implementation
The typed native operational schema (0008), private-dev ingestion bridge, dashboard and read-only Copilot evidence route are implemented in the next slice. See [native operational integration](native-operational.md). The staging procedure above remains offline; the original gates still apply to tenant activation and production import.
