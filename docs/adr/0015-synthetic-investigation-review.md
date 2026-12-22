# ADR 0015 — Repeatable synthetic investigation review

Proposed for WA-022, stacked on the four-machine fixture.

Use the existing target, evaluation, evidence, authorization and case services on
the synthetic fleet. Seed one invented waste limit per machine and evaluate 16
complete hourly increments against a historical clock. The existing strict
comparison uses waste divided by production. A fresh fleet produces 64 decisions
and 38 cases. Reuse existing versions, skip edited targets and preserve reviewed
cases. No automatic action, recommendation acceptance or closure. Keep the
historical forecasting exercise in its separate profile. Sixteen hours provide
insufficient evidence for a multi-day forecast.

For synthetic GET /api/v1/quality, optional quarter_hours=true requires aligned
15-minute UTC endpoints up to 24 hours apart. Aggregate quantities by observed
defect over half-open slots. A missing slot or rejected source returns null.
Observed zero stays zero. The default response and other modes are unchanged.

Compare unresolved stop rules offline with review_stop_variants. Supply a single
machine's normalized state intervals, explicit default-stop flags and predecessor
when known. Clip uptime to the window. Compare episodes starting within it with
episodes touching it, each including and excluding default stops. Excluded stops
still consume downtime. Withhold ambiguous results and keep official MTBF unset.
Synthetic dashboard MTBF continues to count starts. No change to private
eligibility filters, procedure approvals, ingestion or access.

Run python -m release.check_fleet against a fresh read-only fleet. For each
isolated profile in the user guide, match the server's DEMO_WRITE_ENABLED value
in the test environment and run npx playwright test --config playwright.fleet.config.ts
from frontend. The interactive run changes fixture cases. Use a new volume per run.

No schema migration. Revert code with its previous isolated volume or recreate
the synthetic fixture on a fresh volume. Never mix demo and private data.
