# Chunk 22 — Final deployment assurance (15 December 2026)
**Security hold / production NO-GO.** PR #60 source and artifacts remain unchanged; separate QA branch only. [Initial frozen rehearsal run 49459050473](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49459050473): 30 tests passed, three warnings; all three scans completed. Scan job success indicates completed scanning, not a clean image.

| Frozen image | Critical matches | High matches |
|---|---:|---:|
| Synthetic API (demo only) | 0 reported | 89 |
| Private API | 19 | 122 |
| Private Functions | 26 | 195 |

These are scanner matches, not necessarily unique CVEs or exploitable findings; no package-level resolution or risk acceptance has been established. Functions also reported 40 unknown-severity matches. Block activation and production release pending security review. Use the original scan findings and new triage reports (package, installed version, CVE, fix state, available fixed versions). Review applicability, vendor notices, supported base images, fixed package versions and compensating controls. Build a separate reviewed remediation candidate only for identified supported fixes, rerun full regression and image scans; no blanket ignore, blind OS upgrade or automatic risk acceptance. The original frozen candidate is retained as baseline, **not approved for deployment**.

## Executable UAT rehearsal matrix
Run the new QA branch workflow against the pinned #60 application. All new tests/host checks pending fresh execution until actual evidence is recorded. Existing 30-test success applies to the earlier run only.

| Test | Expected result | Method |
|---|---|---|
| UAT-S01 | 8 modules, 15 defects, 152 days, exact 4% weighted waste and 22h MTBF; absent VI schedules unknown | scale/replay test |
| UAT-S02 | 6 concurrent tasks: one accepted revision, one duplicate, 2 consistent reads, one durable agent session | concurrency test |
| UAT-S03 | interrupted connector marked interrupted; expired owner cannot commit; new owner advances checkpoint, health clears | lease recovery test |
| UAT-S04 | database reopen preserves conversation; unknown guidance escalates, no automatic corrective action | restart test |
| UAT-S05 | outage/partial failure/recovery, denied role/mode, source mismatch/replay | existing private activation/backfill tests |
| UAT-S06 | 0006→0007 migration, restore separately, re-upgrade and reconcile | local restore |
| UAT-S07 | exact private Functions image starts with Azurite and disabled mode; authenticated health returns 503 disabled, anonymous denied; repeat after container restart | local host script |
| UAT-S08 | exact image digests and scan matches with remediation inventory; no release until security disposition | Grype + triage |
| UAT-L01 | real tenant sign-in, private network, Graph, Copilot, live recovery and approved domain workflow | PTC-dependent, pending |

## Local client demonstration
Use the independently verified frozen synthetic image only in an isolated local environment; never run private images against PTC or expose demo write paths publicly. Review security findings before running even a demo; if approved for isolated demonstration, obtain the artifact from run 49293007758, verify it with the frozen release tools and confirm image ID. The following commands are a local-only walkthrough, not a deployed client environment:
```sh
python -m release.verify reviewed-synthetic
docker load -i reviewed-synthetic/application-image.tar.gz
# Replace APPROVED_DEMO_IMAGE_ID with independently verified manifest image_id.
docker run --rm --name waste-local-demo --network bridge -p 127.0.0.1:8000:8000 -e APP_MODE=synthetic -e DEMO_HISTORY_ENABLED=1 -e DEMO_WRITE_ENABLED=1 APPROVED_DEMO_IMAGE_ID
```
Open http://127.0.0.1:8000/ on that host, then follow [operator demo](operational-rehearsal.md). Stop the container after the session. Do not share or expose the port. No demo is running from this PR; real user training remains pending. The separate Functions smoke uses only temporary local storage credentials, disabled connector/timer, loopback HTTP, no tenant config or secrets; public base/dependency downloads may be needed. A failure must be inspected, not bypassed by enabling production, auth bypass, or public endpoints.

## Monitoring and incident escalation
Proposed roles and targets are not a contracted SLA. On unexpected scope/data disclosure, security findings, unavailable sources, stale data or broken restore: stop affected runtime/timer/channel; retain redacted correlation, source revision and timestamps privately; alert IT/security and the project owner immediately for critical incidents. Data owner reconciles lineage and totals; DBA handles restores to a separate database; Power Platform owner validates connector and delegated access; QA independently reruns tests and obtains business acceptance. Use [operations guide](../handover/operations.md), [IT request](../integration/ptc-it-request.md) and [deployment checklist](operational-rehearsal.md). Record incident severity, owner, timestamps, evidence, approved remediation, actual verification and handover in private system. Establish agreed support coverage, escalation contacts and response commitments before go-live. No machine control, auto-closure, unreviewed remediation or automated production deployment.
