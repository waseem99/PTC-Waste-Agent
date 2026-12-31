# ADR 0011: independent source clocks (review only)
Status: proposed, synthetic verification; no deployment authorization.

- The dispatcher checks every 15 minutes. Partial waste defaults to 60-minute windows;
  quality defects default to 15-minute delivery windows. Neither implies the other
  source's observation timestamps. State cadence is deliberately unconfirmed.
- Independent homogeneous source manifests and cursor/lease keys; a successful
  poll suppresses another run within its own UTC clock bucket, not another source.
  Failed runs retry without advancing their cursor; never skip items on a shared cursor.
- Canonical interval evidence is read-only; explicit incremental or cumulative
  semantics, counter epochs, units, aligned offset-aware timestamps and revision
  predecessor chains. No fabricated intervals, interpolated resets or historical
  daily resampling. An explicit empty quality batch is zero; absent batch is unknown.
- Aggregate waste counts, then compute the review ratio, not an average of rates.
  Quality occurrence totals are separate; eligible code occurrences are not
  necessarily unique rejects. No action or cross-feed causal linkage is activated.
- Model-facing facts are scoped and aggregate-only for defect counts. Human
  review may inspect exact selected code mappings. Official MTBF and live quality
  evidence remain unavailable pending source contracts.
- New profile v3 pins cadence config and a private canonical feed sidecar by SHA-256.
  v1/v2 remain readable with new policy defaults; old rehearsal helper defaults
  stay compatible but new mixed review explicitly sets source grain.
- Rollback: remove v3 review profile or use prior checksum-bound v2 profile,
  omit synthetic cadence fixture config, revert PR. No schema change or live migration.
  Timers, live routes, tenant access and production imports remain gated.
