# WA-038 — Release decision and acceptance record

**Current decision: NO-GO for production.** Synthetic engineering review is not PTC acceptance. This record is a blank checklist; all client approvals remain pending. Do not enter private names, tenant identifiers, actual data or signatures into this public repository.

| Gate | Required private evidence | Accountable approver | Status |
|---|---|---|---|
| Governance | Private repository, protected main, reviewed PR chain, accepted scope | Business owner / technical lead | Pending |
| Data UAT | Approved schemas, mappings, definitions, targets and reconciled five-month data (WA-034) | Data owner / SME | Pending |
| Agent UAT | Actual Copilot tools, user delegation, approved procedures, safe escalation and independent review (WA-035) | SME / QA lead | Pending |
| UI UAT | Authorized users, accessibility, supported devices, actual forecast validation (WA-036) | QA lead / business owner | Pending |
| IT/security | Azure private network, permissions, identity, live database and restore, scans, pen test, approved workload and monitoring (WA-037) | IT/security | Pending |
| Release | Exact commit, artifact hash, environment, reviewed migrations, prior release, smoke and rollback rehearsal | DevOps | Pending |
| Operational ownership | Training completion, monitoring and escalation ownership, agreed support terms | Business owner / support owner | Pending |

No unresolved P0/P1; lower-priority exceptions require documented owner, compensating controls, expiry and authorized approval. Any changed commit, configuration, data contract, permissions or material procedure invalidates relevant acceptance evidence and requires retest. Record separate named authorized approvers, dates, decision, evidence references and scope in a private controlled system. No approval inferred from a GitHub comment, CI result, JSON example or AI-generated output. Final go/no-go and written deployment authorization are separate. WA-039/040 cannot close before live deployment and accepted handover.

See [pre-UAT plan](../uat/pre-uat-plan.md), [defects](../uat/defect-register.md), [QA assessment](../uat/qa-report.md), [deployment runbook](deployment.md) and [handover](../handover/index.md).
