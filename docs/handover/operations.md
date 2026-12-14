# Operations and support runbook
Actual support contacts, hours, contractual support term, response targets, RPO/RTO and recipients must be confirmed privately. This document does not change the agreed commercial terms.

| Responsibility | Proposed owner role | Acceptance pending |
|---|---|---|
| Source freshness, mapping and reconciliation | Data owner / SME | Yes |
| Identity, permissions, private connectivity | PTC IT/security | Yes |
| Application, Functions, SQL, backup/restore | Authorized DevOps | Yes |
| Copilot tools and approved procedure content | Agent maintainer + SME | Yes |
| Incident triage and client communication | Designated support lead | Yes |

Routine checks: health endpoint, active source revisions, connector last success/failure/expired lease, checkpoint and reconciliation, rejected adapter diagnostics, case queue, authorization failures, alert delivery, backup completion/restore evidence and dependency audit. No payloads, tokens, customer IDs or opaque cursor URLs in logs. Check agreed cadence; local 2h threshold is synthetic, not client SLA.

Incident workflow: capture release/version/time, affected source/equipment scope, redacted error code, impact, reproducible steps and authorized evidence. P0 unsafe advice/access/data loss: stop affected workflow and escalate immediately through approved incident channel; P1 critical calculation/workflow failure: suspend affected use, notify SME/IT, investigate. P2/P3 track with owner and agreed priority. Never auto-delete records or restore over current database. For transient Graph failure retain checkpoint; retry same revision with idempotency. For deleted/missing source, revoked access, delta 410 or rejected mapping: human review, approved reset/reconciliation, no silent deletion. For data correction verify active lineage and halt stale guidance. For backup/rollback follow deployment runbook. Resume only when validated and authorized.

Handover record: confirm named owners, monitoring dashboards, escalation path, repository and access transfer, ticketing channel, support terms and accepted training. Pending client confirmation.
