# PTC IT — Technical access and integration requirements

For coordination only. Please arrange the following through PTC-approved secure channels; no credentials, tenant IDs, source files or customer-specific settings should be posted in GitHub or shared in chat. Please nominate responsible IT, data and business owners and provide an approved private development environment before any live connectivity testing.

| Priority | Request | Responsible owner |
|---|---|---|
| P0 | Private project repository and required review gates; approved development/test resource groups, network design, region and change authorization. | IT / project owner |
| P0 | Azure SQL Database, private endpoint/DNS, Entra-only access, ODBC 18 runtime support, separate migration and managed runtime identities, schema/collation approval and backup/PITR policy. | DBA / IT |
| P0 | Microsoft Entra tenant and API/SPA/connector app registrations, delegated scope, roles, allowed clients, redirect URIs, and assigned test identities with equipment access; include unauthorized test role. | Identity/security |
| P0 | SharePoint sites/drives/List details, selected-site read-only Graph grant to ingestion identity, approved download hosts and source cadence. No source writeback. | SharePoint owner / IT |
| P0 | Representative Quality VI Data, Partial Waste Reports and Machine States sample schemas; five months historical source data; exact internal field names, reporting timezone, expected IDs/counts, correction/deletion policies and units. | Data owner / quality SME |
| P0 | Approved equipment/module/defect master, target thresholds, waste and tag calculations, VI compliance/MTBF definitions, worked reconciliation examples and corrective verification policy. | Quality SME |
| P0 | Copilot Studio development environment and applicable licenses, maker access, approved user-delegated custom connector/connection references, authenticated channels and export/import process. | Power Platform / AI owner |
| P0 | Approved machine-specific troubleshooting libraries and independent content reviewer; allowed actions and escalation boundaries. | Quality/engineering SME |
| P1 | Azure Monitor workspace/action group, authorized recipients, agreed poll cadence and stale threshold, support owners, security/performance test criteria and recovery objectives. | IT / DevOps |
| P1 | Named authorized UAT users, validation schedule, change window and written deployment/rollback approvals. | QA / business lead |

Expected sequence: approve access → private dev connectivity → confirm schemas and mappings → reconcile five-month history → validate identity and Copilot → real UAT/security/restore → formal approval → controlled rollout and training.

No production deployment can proceed solely on synthetic CI. This request does not presume permissions are granted or change the agreed scope, pricing, timeline or support commitments.
