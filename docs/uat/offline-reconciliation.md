# Offline source reconciliation

Use a private working directory outside the checkout. Never commit exports, mappings
or results. The checker reads a single bounded JSON review file, uses no network
and writes only to standard output. It never activates a connector.

## Rehearsal

From the checkout with the project Python environment active, use a new scratch directory.

```sh
scratch=$(mktemp -d)
python -m qa.reconcile_feed --example > "$scratch/example.json"
digest=$(sha256sum "$scratch/example.json" | cut -d' ' -f1)
python -m qa.reconcile_feed "$scratch/example.json" --sha256 "$digest"
```

The sample has 96 good pieces and 4 partial rejects, giving 4%. Four quality
deliveries include three explicit empty batches and two observed defects in the
first batch. The checker preserves independent source windows.

## When exports arrive

1. Preserve original hashes and revisions. Check timezone, source units, machine
   aliases, coverage dates, defect identifiers and report grain against the
   actual file before mapping. Use the [review contract](../integration/partial-scope-review.md).
   The CLI expects normalized data. It does not guess an unfamiliar workbook layout.
2. For a compatible hourly workbook, pass its bytes, explicit source metadata,
   reviewed layout, timezone, unit and revision chain to
   `backend.ingestion.native_review.hourly_waste_rows`. Inspect all warnings.
   Use the test in `tests/test_native_review.py` as an executable mapping example.
   Copy returned envelopes into feed.waste.rows. Supply actual start and end,
   incremental counts and reconciled tag totals. Do not split a daily report.
3. Map each confirmed 15-minute quality delivery separately, with stable event IDs.
   Leave missed deliveries absent. Use an empty events array only for confirmed
   zero observations. For an unavailable whole source set its feed and
   corresponding controls to null. With no waste feed also set unit to null.
4. Populate controls from a separate source tally, one row per expected machine
   including missing machines. Check good, partial and total quality counts for
   each feed's declared range. Use a separate run per reporting period to
   detect offsetting differences. No real stop category is approved by this check.
5. Pin the mapped file's digest from handover. Run the example command with
   that file and digest. Retain the original inputs and receipt privately.
   Control rows are numbered from one. No source names or free text are printed.

Exit 0 means matching totals with complete supplied coverage. Exit 1 means a
gap or mismatch. Exit 2 means invalid content, scope, size or checksum. Resolve
these before human reconciliation. This is a review aid, never release clearance.
