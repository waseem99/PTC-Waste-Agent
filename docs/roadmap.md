# Execution roadmap

| Gate | Deliverables | Exit evidence |
|---|---|---|
| G0 Foundation | Governance, ADRs, local boot, CI, synthetic fixtures, migrations, external dependencies | Clean clone and green tests; contracts documented |
| G1 Vertical slice | Report ingestion, metrics, target breach, dashboard, case state and mock agents | Synthetic end-to-end demo with replay-safe case creation |
| G2 Feature completion | All adapters, historical backfill, MTBF, admin, forecasts, real Copilot, auth and Azure | Approved contracts and live integration tests where access exists |
| G3 Validation | Reconciliation, workflow, UI, security and load tests | Recorded UAT evidence and critical defects resolved |
| G4 Release | Approved deployment, rollback, training and handover | Named human sign-off; production smoke test |

Parallel lanes: lead/DevOps, data/backend, frontend, agent integration, QA. Stable WA IDs identify issues; dependencies are prerequisites. First execute WA-001–006; then dependency-ready G1 issues. A blocked issue does not prevent unrelated synthetic implementation. Do not claim production readiness until G3/G4 gates pass.

Use a short plan per issue, AI implementation and tests, human review, PR evidence and explicit blockers. Delivery dates and resource assignments are maintained privately.
