# Managed Functions engineering review handoff (WA-037/039/040)

**No deployment, provisioning, live ingestion, merge or production authorization.** All artifacts are synthetic/private-dev review material. This replaces any suggestion to use the held custom Functions image as the next deployment route.

## Candidate route and evidence

- Review the stacked PRs in order: [source-specific cadence #77](https://github.com/waseem99/PTC-Waste-Agent/pull/77), [managed alternative #78](https://github.com/waseem99/PTC-Waste-Agent/pull/78), then this managed engineering gate draft.
- Previous exact #78 baseline c4e385d3137c02d24995db79c83d0d00520ad2c4: [Foundation CI](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/50762455242) passed functional/build checks, both API scans and managed package evidence; custom Functions remained held and the legacy release gate skipped. [Standalone managed review](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/50762455191) is prior evidence only.
- Use the new candidate's exact commit and one Foundation CI run. Download artifacts from that run (do not mix runs or rebuild). Verify source and artifact manifest checksums, dependency audits, both API scans and coverage, managed ZIP inventory and lock, package scan and Python audit, disabled smoke and same-run API fixture, synthetic restore and 150-request performance. The independent `managed-release-gate` recomputes them and emits `managed-engineering-review-gate/managed-engineering-gate.json`.
- Required artifacts: `synthetic-release-candidate`, `private-dev-deployment-review`, `synthetic-performance-evidence`, all three `candidate-security-*` receipts, `managed-functions-code-review`, and the final managed gate. The custom image receipt is evidence of its status, never a promotion unit for this route. The legacy `release-gate` is unchanged and must still pass if custom route is ever reconsidered.
- The managed package is purposely marked review-only. Do not remove the guard, enable triggers, connect a tenant, package-publish or use the custom Functions image to bypass a hold. The local SQL/ODBC and Functions checks are not proof of managed Azure OS/host/driver compatibility or security.

## QA and review sequence

| Owner | Before any authorized deployment |
|---|---|
| PM / engineering | Review PR chain, exact candidate and current evidence; confirm P0/P1 closure or documented hold. Keep repository, artifacts and client data private. |
| QA | Execute [UAT scenarios](../uat/pre-uat-plan.md), use [reconciliation templates](../uat/reconciliation/README.md), record expected/actual, defect/retest and evidence. Check cadence, selected-code action restrictions, role enforcement, recovery and independent human review. |
| DevOps | Prepare sandbox topology, cost and isolation review, identity/network, deployment and rollback plan. No create, apply or publish command until explicitly approved. |
| IT / security | Approve managed runtime, private networking, identities, SQL and read-only source access; validate actual host/driver/patch baseline, restore, monitoring and penetration checks privately. |
| Data / business | Supply actual source format/timestamps, signed mapping, reference totals, uptime/UPDT definitions, approved defect codes and action library; approve results against real data. |

## Scope and outstanding dependencies

Hourly partial waste and 15-minute quality are separate input streams, freshness rules and reconciliation grains. Use only scoped demo machines and selected defect codes; actions are sample-only until approved, and scale via approved mappings with the same calculations. MTBF = uptime / UPDT stops; verify actual source interpretation and zero/missing cases. Full scope, actual timestamps/time zone and source files, approved action library, identity/access, actual Azure SQL/managed-host compatibility, real Copilot configuration, production-like performance, UAT and deployment remain unverified.

Any authorized later synthetic Azure rehearsal needs a separate approved sandbox, budget, disabled connectivity and exact reviewed artifacts. Managed Functions host and driver validation and production-capable package are subsequent gated work. Rehearse rollback using isolated data and approved infrastructure before production; follow [rollback runbook](deployment.md) and retain prior immutable artifacts. No transition from this engineering gate directly to deployment.
