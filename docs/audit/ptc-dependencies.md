# Private integration and acceptance checklist
All items pending unless a named authorized owner records verified evidence privately. Do not enter actual credentials, tenant IDs, private source files or operational procedure content in this repository. This is a generic request list, not evidence of client authorization.

| ID | Required from authorized PTC / project owner | Owner role | Enables |
|---|---|---|---|
| G1 | Set repository private, protect main, required reviewers and CI, confirm retention and secret handling; review parallel draft disposition and canonical PR chain | Repository owner / IT | WA-001, all approvals |
| G2 | Written approved scope, named line/module/equipment and defect master, users/roles, boundaries, acceptance owners | Business lead / SME | WA-002/005/017 |
| D1 | Approved representative source files and schema samples for quality observations, waste reports, machine state intervals; identify SharePoint Lists vs files, field types, IDs and update/deletion semantics | Data owner | WA-008–011 |
| D2 | Five months of actual historical sources, reporting timezone and windows, source freshness cadence, version/correction policy, expected counts and reconciliation baseline | Data owner | WA-016/034 |
| D3 | Approved production denominator, overlapping-tag interpretation, missing/zero behavior, VI schedule and completeness, state/failure transition and MTBF definitions, target versions, independently worked examples | Quality SME | WA-012–014/034 |
| D4 | Approved before/after evaluation windows and intervention validation policy, recurrence and closure criteria | Quality SME / reviewer | WA-019/028–030 |
| I1 | Approved private Azure dev/test/prod subscription and resource groups, region/SKU/budget, VNet/private endpoints/DNS, egress allowlist, monitoring and recovery design | IT / DevOps | WA-031/033 |
| I2 | Azure SQL Entra admin and separate managed identities/least privilege SQL users, migration authorization, backup retention, RPO/RTO, PITR/restore and private connectivity test | DBA / IT | WA-031/037/039 |
| I3 | Entra tenant, API/SPA/connector app registrations, delegated Waste.Access, app roles, approved client IDs, redirect URIs and user-to-equipment grants; separate test accounts incl. denied user | IT/security | WA-032/035 |
| I4 | Graph application identity with selected-site read permission, exact approved sites/drives/items/List IDs, download hosts, manifest, cadence and delta reset/deletion review rules; no writeback | SharePoint owner / IT | WA-011/016/033 |
| A1 | Approved private Copilot Studio environment, licenses, maker permissions, solution/connection references, end-user delegated identity, channel policy and controlled export/import | IT / AI owner | WA-025/035 |
| A2 | Actual approved machine-specific troubleshooting documents, content owner, permitted steps, defect/equipment mappings and independent path sign-off | SME | WA-027/035 |
| Q1 | Named UAT participants and evidence, approved device/browser matrix and accessibility criteria, real forecast performance criteria, workload and security review/pen-test authorization | QA / business / IT | WA-034–037 |
| R1 | Approved release decision with no unresolved P0/P1, exact artifact, signed change window, rollout and rollback authority | Authorized approvers | WA-038/039 |
| H1 | Actual training participants, monitoring owners, support channel, agreed support terms and escalation, handover sign-off | Business / support lead | WA-040 |

Never request credentials over chat, email, public issue or workflow input. IT should grant scoped access to authorized identities, preferably managed identities, via their approved secure process. Keep the synthetic service off the live tenant. Current app/ingestion guards intentionally reject live mode; successful mock integration does not authorize removal. After access, implement and test real runtime in private dev, then reconcile, UAT, release approval, deployment and training in that order.
