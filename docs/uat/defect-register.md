# Synthetic pre-UAT defect register
Review findings and corrective changes. Regression results must be checked in PR CI; not a claim of production security certification.

| Ref | Severity (provisional) | Finding | Correction / verification |
|---|---|---|---|
| QA-01 | P1 | Previously recorded breach could continue after its source was superseded or rejected. | Recheck active source heads/latest rejection and evaluation identity on agent reads/advances. Stop, retain history, require human review; stale answers do not advance. |
| QA-02 | P1 | Replayed agent response could expose withdrawn recommendation. | Revalidate current procedure and session/case versions on replay. Return safe current view when stale. Hide active choices outside investigating state. |
| QA-03 | P1 | Review could use a superseded original breach baseline. | Require active, nonrejected breach lineage before selecting post-action evidence. |
| QA-04 | P1 | Scoped but unassigned operator could escalate another operator's investigation. | Require assigned owner for operator escalation. Manager/reviewer permissions retain existing limits. |
| QA-05 | P2 | API accepted unbounded JSON and lacked explicit no-cache/frame/sniff headers. | Enforce 64 KiB body ceiling including chunked transfer; no-store for API; frame denial and no-referrer. Validate in CI. |

| QA-06 | P1 | First audit: 22 Python advisories (PyJWT/Starlette); 3 high Node findings (Playwright/Vite). | Upgrade to audit-recommended fixes and resolve compatible FastAPI; rerun scan and tests. |
| QA-07 | P2 | Initial 15-user test: 150 requests, 0 errors, p95 11979.49 ms (forecast p95 12129.68 ms), 5.38 req/s; failed 10s gate. | Batch report tags/channels, reuse source lineage per read, compute regression coefficients once per backtest origin. Re-run same workload and gate. |
| QA-08 | P1 | Selecting the active machine again could leave the queue loading indefinitely. Reopening the active case could hide its details and discard a draft. | Keep the current selection and unsaved note on repeated clicks. Clear case inputs on a change of case or persona. Retest F31 on desktop and mobile. |
| QA-09 | P2 | On small screens the selected investigation opened below the entire queue, outside the viewport. | Focus the selected detail and offer a return to the queue. Check keyboard navigation and phone layout in F31. |
| QA-10 | P1 | A server enabled for demo writes advertised actions even at browser addresses where every command failed with 403. | Match the current browser origin against the API’s existing command list. Display a read-only notice when blocked. Verify F33. |
| QA-11 | P2 | An unassigned operator could see escalation despite the ownership check. Manual actions could be submitted without the time requested by the form, and missing review evidence had no explanation. | Match the controls to ownership, require a manual action time in the form and explain escalation when no comparable report exists. Verify F32. |

Residual risks: synthetic data only; live Azure SQL, Graph and Copilot unproven; real app ingress limits, CSP and TLS enforcement, complete access audit, real identity validation, private network, retention, dependency lock/SBOM review, production load and restore not approved. Security scanning is not a penetration test. No release or issue closure until acceptance evidence and human approval.
