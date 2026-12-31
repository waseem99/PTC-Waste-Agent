# Native operational integration

## Contract and protection
Migration 0008 adds six native tables alongside the legacy schema. Reviewed waste, tag, state and catalogue evidence stays separate from synthetic KPI inputs. Source revisions are immutable; a corrected source changes only its active head after the expected predecessor is checked. Accepted replays are no-ops. The importer verifies the staging digest and database, record types, rate and count reconciliation, explicit one-to-one equipment mapping, calendar boundaries and non-overlap. Failed batches roll back.

The verified dashboard and Copilot routes use equipment-scoped authorization. The dashboard shows day-level waste rates, denominators, tag Pareto, shift elapsed durations and coverage. The model view is bounded and uses opaque tag identifiers instead of raw labels or notes. Legacy KPI/quality/trend/action paths are unavailable for native equipment. Missing observations, uncertain units and incomplete coverage are not fabricated.

## Private operator runbook (dev only)
1. IT reviews the database migration and private connectivity; take a verified backup. Generate review SQL with `sh infra/migration-plan.sh /private/sql`. Apply only the script for the observed schema, upgrade to 0008, and verify grants and revision.
2. Use the reviewed native source staging procedure. Close its SQLite store, check integrity, and calculate SHA-256. The staging store, config and source exports must remain outside the repository.
3. Prepare restricted JSON with exactly `sha256`, `equipment_aliases` (observed aliases to existing canonical equipment IDs), `approved_units` (per alias; null until confirmed) and `expected_heads` (logical source key to existing operational source ID when replacing). No automatic creation of equipment or inference of units. Confirm calendar and approved scope.
4. With the existing authorized isolated private-dev ingestion identity and private activation configuration, run:

   ```sh
   python -m backend.ingestion.native_operational --staging /private/staging.sqlite --config /private/import.json
   ```

   The CLI refuses other roles/modes and paths beneath the working repository. It returns only reconciliation counts or a blocked status. Investigate errors locally with authorized personnel, never in public CI.
5. Re-run the same import and verify unchanged counts, then check the verified native evidence endpoints and dashboard using both authorized and unauthorized equipment scopes. Test a controlled replacement and restore rehearsal on a disposable copy.
6. API identity needs read-only access to native tables; ingest identity needs SELECT/INSERT and UPDATE on native_source_heads only (see deployment checker). No delete or native evidence update privileges. No migration privileges for application identities.
7. Native evidence is not a quality-event history. No predictive targets, inferred MTBF, troubleshooting advice, or automated actions are enabled by this slice. Confirm compatible units and full source coverage before cross-machine comparisons.

Migration downgrade refuses to destroy populated evidence tables. A reviewed database restore, not deleting the evidence, is the recovery path. Review SQL Server integration, Entra/Copilot, private network, security scan, and UAT before any production rollout. This is not a production loader or a live tenant deployment.
