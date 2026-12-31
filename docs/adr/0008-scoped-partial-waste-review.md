# ADR 0008 — scoped partial-waste review (proposed)
Status: proposed, review only (WA-008/010/012/014/025/035).

## Decision
Use a separately created, explicit four-equipment review replica and the existing
native evidence adapter. Only partial-rejection report evidence and machine-state
intervals enter this replica; legacy catalogue and other equipment are excluded.
Preserve original daily report reconciliation internally. The scoped dashboard and
model projection expose partial counts, rates and tag shares, not whole-waste metrics.
Restrict the verified router to equipment, identity, workspace and native evidence
reads. No fallback to synthetic/legacy analytics or investigation/command tools.

Change the disabled/default Functions acquisition cadence to 15 minutes. Keep daily
historical evidence at its actual grain. Validate proposed incremental 15-minute
records with exact windows, counts, tag reconciliation and source lineage. No automatic
cumulative-counter differencing, daily-to-interval interpolation, or new live timer.
Counter mode, actual interval schema, replay/correction policy and private source
permissions need approval before connecting this contract to a live ingestion writer.

MTBF = uptime in hours / number of UPDT stops. Preserve the numerator and count
separately. No-stop or missing count is N/A. A human-only *draft* candidate groups
adjacent observed unplanned intervals as one episode; a stop intersecting the left
boundary counts once in this provisional model. Unknown state or incomplete duration
coverage withholds the candidate. Confirm event identity, UPDT included/excluded
categories, cross-window attribution and worked examples before publishing MTBF.
No candidate is supplied to Copilot.

Stage authoritative catalogue and action-sample workbook rows with source digest and
row provenance in a private sidecar. Validate unique codes, component-code composition,
a bounded archive and exact column contract. Inert external workbook links in a
catalogue are never resolved; the only permitted formula is a same-row code
concatenation independently checked against the cached code. Action sheets are
data-only/no formulas. Link only exact explicitly mapped equipment/rejection tags;
all catalogue joins and action approvals remain pending. Do not generalize sample
actions to another equipment, treat sample counts as current evidence, or expose draft
text to a model. The scoped dashboard exposes review counts only.

## Consequences
No database migration, schema head remains 0008. Existing default synthetic/legacy
profiles are unchanged. The scoped profile requires an authenticated isolated
SQLite review environment, explicit private profile digest, sidecar digest and
private input paths; not accepted by the production/private-dev runtime. New scope
authorization and live native source/interval writer must be separately reviewed
before client activation. No hardware control, real tenant calls or production
deployment. Retain prior reviewed package and review replicas; rollback by reselecting
a prior separately reviewed code + profile pair, never data deletion or downgrade.
