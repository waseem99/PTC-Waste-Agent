# Chunk 28 — deployment-day execution and evidence retention
**15 December 2026 — review-only, NO-GO.** No live deployment or scheduled change is authorized.

## Current engineering checkpoint
Candidate PR #63 commit ef3a3b9c9782227ce7bae1f52869e3ba8a023c0b, run [49466393207](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49466393207). At the checkpoint, 10 pre-security jobs passed; private-image packaging was still running. Python 174 passed (1 opt-in skipped), operational 4 passed, SQL 2 passed; 150 synthetic HTTP requests, zero errors, p95 2476.26 ms. The previous exact-commit security evidence at a31a94a8c588af084631dacfff796eab1f104655 showed 369 high/critical and 69 unknown matches; do not transpose counts to the newer commit. New scans and clean local host JSON evidence are required. No waiver or security-cleared freeze. Original #60 remains the historical baseline.

Vendor check: Microsoft's registry still identifies mcr.microsoft.com/azure-functions/python:4-python3.12 as a supported channel (https://mcr.microsoft.com/en-us/product/azure-functions/python/about ; https://learn.microsoft.com/en-gb/azure/azure-functions/container-concepts). The 8 Dec 2026 .NET servicing release is documented at https://github.com/dotnet/core/blob/main/release-notes/10.0/10.0.16/10.0.16.md. This does not verify that the supported Functions base and extension bundle contain all three fixed packages. Do not substitute host assemblies. Require the rebuilt image's exact digest, scan inventory and supported vendor release evidence before declaring closure.

Exception register validated locally as 438 rows, SHA-256 6bbd187d3461d37e0136d8fdb8d4f4a917afecf65b702f9f1ebd493b6e4acfe1, for prior candidate only. The CSV contains fields for disposition, applicability, controls, owner, approval reference, approver, expiry and retest. All remain subject to independent security review; no approvals recorded by this work. Refresh against the new candidate, compare identities and retain historical evidence. No blanket acceptance.

## Deployment-day execution plan (relative to approved window)
Each gate needs a private evidence reference, accountable named approver, time and decision; no automatic move to next gate. All live tasks pending. PTC's previously stated 27 Dec target is not an approved window. Use this sequence for an authorized private-dev integration first; production requires a distinct reviewed production-capable release, actual UAT and approval. Do not compress the steps to meet a date.

| When | Responsible role | Required action and gate |
|---|---|---|
| Before scheduling | Project owner / PTC IT | Confirm named owners, private repo/review gates, dev environment and scope, licenses, source access, approved data and procedures. |
| Before scheduling | Security / QA | All fresh exact-commit engineering jobs, image security gates, supported patch disposition, SBOMs, host JSON and signed review; no unresolved P0/P1. No bypass of current zero-high/critical gate. |
| Before scheduling | DevOps | Copy approved bundles and evidence to restricted storage, verify hashes and origin, record image/registry digests, immutable previous release and reviewed migration. Confirm retention. |
| Before window | Network / Entra / DBA | Approve resource design, private DNS/endpoints, ACR pull and egress, identity isolation, least-privilege grants, Azure SQL revision/collation, backup/PITR and test separate restore. |
| Start of approved window | Change owner | Confirm approval reference, support contacts, rollback triggers, validated backup and restore, no unexpected drift. Pause poll and affected writes; record checkpoints. |
| During private-dev window | DevOps / DBA | Deploy only exact approved private images disabled, reviewed schema/master plan via migration principal; run preflight against approved config. No seed or runtime DDL. |
| During integration | Data owner / IT | Authorize read-only Graph sources, reconcile five calendar months against independent totals, verify correction/replay and missing data handling; keep polling disabled until authorized. |
| During integration | Identity / Power Platform | Check allowed and denied delegated users; validate private Functions storage/host, Entra and Copilot read-only connector; no public fallback or live guidance/write activation. |
| Before go-live | QA / SME / business | Complete actual data/UI/agent UAT, independent approved library review, production-capable release and security sign-off, incident/restore drill and user training. |
| Authorized go-live only | Change owner / DevOps | Promote reviewed production-capable release; monitor freshness, health, error and scope; enable only approved functionality after smoke checks. |
| If any gate fails | IT / incident owner | Stop affected workflow, disable poll/connector/channel, preserve redacted evidence; restore approved compatible prior image/config or separate validated DB restore and reconcile before switch. Repeat smoke, obtain independent restart approval. |
| After acceptance | Support lead / business | Record release decision, accepted training, named monitoring/escalation owners, support commitments and follow-up; no automatic closure. |

## Artifact retention
Do not delete or rebuild the historical evidence. Current candidate artifacts observed at checkpoint:
- synthetic-browser-evidence: artifact 16845545749; expires 2027-03-15T04:51:58Z.
- synthetic-performance-evidence: artifact 16845341393; expires 2027-03-15T04:51:58Z.
- synthetic-release-candidate: artifact 16844843433; expires 2026-12-29T04:53:31Z.
- dependency-audit-evidence: artifact 16843913987; expires 2027-03-15T04:51:58Z.
- microsoft-integration-build: artifact 16843873829; expires 2027-03-15T04:51:58Z.
The private bundle and current security artifacts were not yet available at this checkpoint. Record their exact IDs after upload. Previous run 49464615240 inventory is in [IT handover](ptc-it-handover.md), section 7. GitHub's CI artifacts expire; no claim of permanent archive transfer. Authorized IT must retain exact copies in approved private storage before expiry and record SHA-256 and access. Keep candidate source SHA unchanged while CI runs; document-only branch is not a released build. Refer to [deployment runbook](../release/deployment.md), [private activation](../integration/private-activation.md), [acceptance](../release/acceptance.md), [security review](security-exception-review.md) and [IT handover](ptc-it-handover.md).

No additional application changes, release approval, exception, contact with PTC, external scheduling, or production activation.
