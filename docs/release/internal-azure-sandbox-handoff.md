# P0 — Internal Azure sandbox handoff (synthetic only)

**Status:** No Codistan Azure account/sandbox supplied; no resources provisioned, no deployment, no live tests. Qamar owns setup, Ukasha independently verifies, Arif coordinates. No PTC access or customer information is needed.

## 1 — Qamar: prepare and obtain approval
- Create/identify a separate Codistan Azure subscription or isolated sandbox resource group; use named company identities, MFA and least privilege. Do not use PTC tenant or personal secrets.
- Confirm subscription owner, available credits, approved budget/cost ceiling, region, expiry and deletion owner. Free account/credits do not mean every resource is free. Do not provision until the owner confirms costs and IT/security reviews the image scan.
- Use an already approved isolated Linux VM/runner in the sandbox for the first smoke. Private connectivity via approved VPN/Bastion; no public demo ports, no public SSH. No Graph, Entra PTC identity, SharePoint, SQL, Copilot connection, client fixtures or credentials. Do not use the production Bicep template for this trial.
- Qamar records tenant/subscription/resource group privately (not in Git), reviewer sign-off, artifact SHA-256/commit/image ID and planned expiry. Run Azure account and resource group checks locally with the approved account: `az account show`, `az group show --name APPROVED_SANDBOX_RG`. Review existing resource policy and access. If no authorized subscription or security/infra approval, STOP.
- The existing release documentation forbids synthetic deployment into a live tenant until reviewed. This test runs the existing isolated local rehearsal inside the authorized sandbox VM only after the owner approves that specific exception to the local-host rule; no public app service or customer-facing endpoint. No skipped gate or exception is implied by this handoff.

## 2 — Qamar: after approved source, scan and sandbox are available
- Download the exact **approved synthetic release artifact** from trusted successful CI, independently verify manifest digest from approval and `python -m release.verify reviewed-synthetic` with the matching pinned tooling.
- Install Docker/Linux prerequisites via approved package sources. Load exact saved image; compare `docker image inspect IMAGE_ID --format '{{.Id}}'` to manifest. Do not rebuild or use a floating tag. Do not use private API/Functions artifacts or the non-promotable Azure Linux study builds.
- Follow the local-only [deployment assurance](deployment-assurance.md) command on the isolated VM; bind only 127.0.0.1:8000, no public network/routing or production config. Keep synthetic environment and local SQLite database, no real client dataset. Access from the authorized host only through approved private mechanisms. Any findings/approval gap stops execution.
- Start smoke, save timestamp/commit/image identity privately. Test cleanup: stop container, remove local demo volume and credentials, confirm no unexpected services or charges remain. IT owns approval for deletion of resources. Do not delete shared resources.

## 3 — Ukasha: acceptance evidence
| Check | Pass condition |
|---|---|
| Security review | Exact image scan meets unchanged gate; human review complete |
| Environment isolation | Separate sandbox; no public ports; no customer connection |
| Installation | Exact verified image runs non-root; health returns OK |
| Demo data | Only synthetic fixtures; demo-summary loads |
| KPI | DEMO-01, fixture period 2020-01-01T00:00Z to 16:00Z = 4.666667% |
| Functional UAT | Prior synthetic regression cases; dashboard, ingestion/replay, defect Pareto, trend, configured targets, troubleshooting escalation, roles |
| Restart | Health and synthetic expected results verified after restart; document persistence scope |
| Rollback/cleanup | Stop, restore approved prior candidate or rebuild from approved artifacts; no customer data; confirm costs/expiry |
| Report | Record actual pass/fail/not-run, screenshots from synthetic only, logs redacted, issues with owners |

Arif records results and gets Qamar/Ukasha report. Separate live PTC Azure SQL, Graph, SharePoint, Entra and Copilot tests remain gated by client IT and approved data mappings. This is neither a PTC deployment nor private application integration sign-off.

P0 follow-up: [Managed Functions code-only study](p0-managed-functions-study.md) provides a separately gated, disabled alternative for review. Keep the full Functions container security hold; a managed package scan does not certify the Azure platform. No sandbox approval or provisioning is implied.
