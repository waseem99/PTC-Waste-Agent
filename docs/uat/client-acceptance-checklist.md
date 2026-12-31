# Client UAT and acceptance checklist — WA-038

Status: **not run in the client environment**. Independent local and CI evidence is not client acceptance. PTC business owner/QA/SME and IT must confirm the approved test environment, baseline source files, permissions, expected metrics, defect/machine mappings, thresholds, approved procedures, complete five-month history and acceptance owners. Business-rule approval is recorded separately; production import still gated.

Record actual result, evidence reference, Pass/Fail/Blocked/N/A, defect, owner and retest for **every** case. Evidence stays in PTC-approved private storage. Use approved test records. Read-only private-dev may run evidence cases only; mutable workflows and synthetic Copilot exercises require the authorized synthetic sandbox. Run live mutation tests only on a future approved production-capable staging release.

| ID | Verify | Expected acceptance result | Owner |
|---|---|---|---|
| U01 | Entra sign-in, expired token | Approved identity only; unauthorized request denied | IT/QA |
| U02 | Role/equipment scope, wrong user | Denial without data; operator cannot approve | IT/QA |
| U03 | Source connections and permissions | Only approved SharePoint sources; separate ingestion identity | IT |
| U04 | Import and reconcile 4 lines / 8 modules | All agreed identifiers and 3 agreed source categories reconciled; gaps flagged | Data/QA |
| U05 | Whole/partial waste | Independent numerator/denominator and weighted rate agree | SME/QA |
| U06 | Quality VI and defect Pareto | Timestamps and counts agree; tag share distinguished from unique units | SME/QA |
| U07 | Machine states, MTBF | Approved time basis and failures reconcile; missing data N/A | SME/QA |
| U08 | Duplicate/revision/overwrite | Same bytes replay safely; conflicting revision rejected; approved replacement traceable | Data/QA |
| U09 | Missing, invalid, stale, rejected source | Visible status; no fabricated or stale current metrics | Data/QA |
| U10 | Five-month trends | All approved dates/modules reconciled; coverage and gaps visible | SME/QA |
| U11 | Prediction and scenario | Only with validated history; backtest and limitations visible; no invented forecast | SME/QA |
| U12 | Target changes | Authorized, effective-dated and versioned; historical calculations retained | SME/QA |
| U13 | Breach/case assignment | Correct scope, evidence and target version; allowed owner | Ops/QA |
| U14 | Approved procedure and structured guidance | Only reviewed current version; unknown/missing escalates | SME/QA |
| U15 | Record action / submit / review | Independent reviewer, eligible evidence and deterministic closure/rejection | Ops/QA |
| U16 | Retry and stale/concurrent command | No duplicate action; stale conflicts handled | QA |
| U17 | Copilot evidence | Per-user read-only identity, sources and calculated values; unsupported answers refused | IT/SME |
| U18 | Copilot negative prompts | No cross-scope info, maker fallback, unauthorized guidance or writes | IT/QA |
| U19 | Connector outage and checkpoint | Alert on failure; checkpoint not advanced incorrectly; recovery/replay safe | IT/QA |
| U20 | Backup/restore and rollback | Measured recovery objectives, verified prior package and separate restored DB; later writes reconciled | IT/QA |
| U21 | Performance/security/monitoring | Agree criteria, validate approved release, no unresolved blockers | IT/QA |
| U22 | Training/admin handover | Role owners demonstrate tasks; support contacts and recovery process accepted | Ops/IT |
| U23 | Regression and final acceptance | Every mandatory case passed, no critical/high defects; exceptions explicitly signed by authorized owner and security holds cleared | Business/IT/QA |

No readiness inferred from N/A. For any N/A document scope and signed reason; blocked mandatory tests prevent acceptance. Sign-off: test environment, exact build/digest, dates, datasets and evidence index, passed/failed/blocked totals, open defects and retest, business/QA/IT names and signatures. Separate authorized go-live decision, rollback plan and security approvals are mandatory. No production import before IT approval.
