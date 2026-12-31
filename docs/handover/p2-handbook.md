# P2 handover handbook — WA-040

Read alongside [operator guide](user-guide.md), [administrator guide](administrator-guide.md), [training](training.md), [deployment](../release/deployment.md), [recovery](../release/p2-recovery.md), and [UAT checklist](../uat/client-acceptance-checklist.md).

## Users
1. Sign in with your own authorized Microsoft account. Choose assigned line/module and reporting window; verify freshness and source revision. Never interpret blank/N/A as zero.
2. Review waste and Pareto. Rates use matching numerator/denominator, not averages of rates. Whole and partial waste have separate denominators; tag share is not a count of unique rejected units. Use source references.
3. If verified data crosses a configured threshold, review the breach. In the approved synthetic training environment only, manager assigns, operator investigates with approved structured questions, escalate if evidence is absent/stale, record action and request independent reviewer verification. Never act on automated suggestions alone.
4. Review trend and forecast only with sufficient validated data; forecast is not proof of cause or savings. Current private-dev shows native evidence and read-only Copilot; no unsupported guidance, mutations, or forecast from incomplete native evidence.
5. Report missing/stale data, unsupported answers or access problems to the agreed support owner. Do not share credentials or customer records publicly.

## Administrators
- Review approved equipment and user scope; configure versioned metric targets, mappings and effective timestamps. Retain historical records; do not directly edit data.
- SME independently reviews and versions machine/defect procedures; use only approved references and withdraw invalid versions. Verify no stale guidance on reload.
- Review connector freshness, source revision, rejects, reconciliation and audit. Pause on duplicate conflicts, invalid denominators or unexplained differences; request correction and replay original approved revision through controlled ingestion.
- PTC IT controls Entra, delegated permissions, SharePoint reads, separate ingestion principal, private SQL and network, Copilot connection references. Do not enable production by changing flags or using maker credentials.

## Training and support
Suggested 90-minute role-based session: 15 min all users (scope, source evidence, N/A); 20 min operator (synthetic investigation/escalation); 15 min manager/reviewer (independent verification); 15 min admin/SME (targets/library); 15 min analyst (trends/limitations); 10 min IT/support (incident and recovery). Record attendance, exercise outcome, gaps, owner and retest. Train on synthetic data first; actual user training and final acceptance pending.
- Qamar prepares approved sandbox and IT deployment handoff; Ukasha independently tests and collects evidence; Arif coordinates release, blockers, report and client appointments. PTC business owner, SME and IT names to be confirmed.
- Incident: capture time, environment/commit, source ID or case ID, symptom, impact and reproduction in private records; send to designated support owner. Stop unsafe guidance, unauthorized access, corrupt data or failed migration immediately. Agree actual response commitments and escalation contacts before go-live.
