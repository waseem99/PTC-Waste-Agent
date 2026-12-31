# Chunk 16 — consolidated engineering review candidate

> Historical review. Preserve the evidence for the revision described below. Use the [current consolidation record](../release/consolidation.md) for branch decisions.

Decision: **NO-GO for production.** All information below is generic engineering evidence. No client data, credentials, tenant identifiers, approvals or configuration values may be committed.

## PR ancestry and review strategy
Verified 14 December 2026: all PRs #41–57 open, draft and reported mergeable against their individual bases. Each canonical base SHA matches its parent's head SHA. Main at 1c72cef9fa4a42641b4fe4d518214bcc856b3c5e; PR #57 at eaf989a63621f03a29dfb6d2d0d212fd0658393e, 66 commits ahead and zero behind main. Canonical sequence: #41 → #42 → #43 → #44 → #45 → #46 → #47 → #50 → #51 → #52 → #53 → #54 → #55 → #56 → #57 → this candidate. This branch starts from exact #57 head. PRs #48/#49 are alternate drafts (8 alternate commits, 36 canonical commits since #47). They use different integration modules, migration heads and endpoint contracts. Do not merge their overlapping code or migrations. Retain for explicit human disposition; see [earlier audit](../audit/release-readiness.md) for alternate safety behavior already ported and outstanding gaps.

Choose one review strategy: aggregate review against main (after owner authorization and re-comparison), OR sequential canonical review with base retarget and fresh CI as needed. Do not combine overlapping merge strategies. No merges or issue closures performed. Repository public: private inputs forbidden, owner privacy/protection confirmation required.

## Verified baseline evidence
PR #57 Foundation CI [49288149703](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49288149703) returned success; all 12 jobs completed successfully: python, frontend, container, secret-scan, browser, infrastructure, sql-compat, dependency-audit, performance, release-candidate, private-image, release-gate. Six unexpired artifact metadata records observed: synthetic-release-candidate (16752890385), dependency-audit-evidence (16751990404), synthetic-browser-evidence (16751179725), private-dev-deployment-review (16750894727), synthetic-performance-evidence (16750734561), microsoft-integration-build (16750364793). This verifies job status and artifact presence only, not contents or production suitability. Disposable SQL Server workflow covers migrations 0001–0007, replay, weighted KPI, case assignment, action and independent closure; not Azure SQL or real identity proof. Browser/agent/backfill runs are synthetic. Fresh PR CI required for this candidate.

## Exact-commit engineering receipt
Run the normal Foundation CI on the new draft PR. From an authorized reviewer workstation, export the exact run, jobs and artifacts JSON with authenticated GitHub CLI (no secrets in exports). Substitute the numeric run ID and 40-character reviewed head:
```sh
gh api repos/OWNER/REPO/actions/runs/RUN > run.json
gh api 'repos/OWNER/REPO/actions/runs/RUN/jobs?filter=latest&per_page=100' > jobs.json
gh api 'repos/OWNER/REPO/actions/runs/RUN/artifacts?per_page=100' > artifacts.json
python -m release.review_evidence COMMIT run.json jobs.json artifacts.json
```
Ensure exports complete; if paginated, consolidate from all pages. Rebuild/re-run rather than mix attempts or expired artifacts. The checker rejects mismatched SHA, failed/skipped jobs, wrong attempts, missing or expired artifacts. It is an offline consistency check, not proof of authenticity, artifact hash validation or a signature. Obtain exports from GitHub independently; download and verify exact packages via release.verify and release.private_bundle; record manifest digests privately. Manual synthetic rehearsal requires approved main push CI and remains separate. Re-run after changes; no production promotion.

## Consolidated UAT and external gates
All actual acceptance pending. Link private evidence to candidate commit, exact config hash, named authorized approver, date, observed outcome and rollback reference; never paste it here.

| Gate / issue | Required acceptance | Owner role |
|---|---|---|
| Governance / WA-001–005 | Private repo, main protection, approved scope and review strategy | Repository owner / IT |
| Database / WA-006,031,039 | Reviewed migration, separate principal, least privilege, actual Azure SQL / private DNS / restore validation | DBA / IT |
| Sources / WA-007–011,016,033 | Approved mappings and site-only read access; five complete months with independent counts, replay and scheduled checkpoint isolation | Data owner / IT |
| KPI / WA-012–014,034 | Weighted denominators, tags, VI coverage, MTBF and target definitions with approved worked examples | SME |
| Agent / WA-015,017–019,022–027,035 | Real delegated login and Copilot solution; approved procedures, safe escalation, persistent scoped workflow, independent review; domain writes and guidance stay disabled until separate approval | SME / QA / AI |
| UI & prediction / WA-020–021,028–030,036 | Role and accessibility UAT, real history/backtest, assumptions, outcome evidence | QA / business |
| Security / WA-032,037 | Private endpoints, real positive/negative identity matrix, penetration/capacity/monitoring and recovery evidence | IT/security |
| Release / WA-038–039 | No unresolved P0/P1; signed release/rollback authority, verified package, smoke, separate change approval | Business / DevOps |
| Handover / WA-040 | Training, support and alert ownership, accepted handover | Support / business |

## IT onboarding and rollback
Follow [IT request](../integration/ptc-it-request.md), [private activation](../integration/private-activation.md), [deployment rehearsal](../integration/deployment-rehearsal.md), [acceptance](acceptance.md) and [issue matrix](../audit/issue-matrix.md). The earlier issue matrix describes the #54 audit; later PRs implement more offline controls but do not satisfy live acceptance. Prioritize owner privacy/review, approved dev resources and identities, source/master/rule approvals, read-only activation, private history reconciliation, actual Copilot and UAT. No public fallback or unapproved grants. Run permission and smoke preflights in authorized private-dev only. Keep timer, domain writes, guidance and production activation off by default. Stop on mismatch; disable runtime and connector, preserve previous images/config and private evidence; restore separately under DBA authority. No automatic deletion/downgrade. Actual restore, full Functions host/storage boot, live alerts and solution import/export still pending. All client access, UAT, security and deployment approvals must be performed by authorized owners.
