# Chunk 23 — Security hardening and release requalification (15 December 2026)

**Deployment hold.** This is a new remediation candidate based on the unchanged frozen #60 source c4ee74145e2f31be36e5c6f9713fe68dec64e34b. No actual PTC access, approval, merge or deployment. Do not use old package artifacts as remediated images.

## Verified baseline

[PR #61 operational rehearsal 49459621965](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49459621965): all five jobs succeeded, 32 synthetic tests passed with four warnings; actual frozen Functions host boot and restart passed on local Azurite, disabled health response and anonymous denial verified. No live Azure validation. Scanner jobs were intentionally report-only; results below are not acceptance.

| Image | Critical matches | High matches | High/critical matches with fix versions listed |
|---|---:|---:|---:|
| Synthetic API | 0 reported | 89 | 31 |
| Private API | 19 | 122 | 23 |
| Private Functions | 26 | 195 | 9 |

Total 451 high/critical matches, 63 with scanner-listed fixed versions; these are per-package scanner matches, not unique vulnerabilities or proof of exploitability. Frozen Functions also had 40 unknown matches. Detailed original evidence: [synthetic](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49459621965/artifacts/16841267975), [private API](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/49459621965/artifacts/16840603833), and Functions scan job in the same run. Preserve each original report. The available fix count does not establish that a supported vendor repository currently provides those versions.

## Remediation implemented

- Rebuild from refreshed supported Python/Node and official Azure Functions v4 base tags, resolve and record exact registry digests using existing release build procedures. No unverified upstream tag substitution or distribution migration.
- Patch installed Debian package families identified by the scans using existing signed APT sources, including OpenSSL, curl, libc, SQLite, Kerberos, Perl, and other affected families. Fail on unsupported distribution, repository failure or package removal; avoid adding packages solely to patch absent components. Capture installed versions and rescan; no claim all scanner fixes are available.
- Preserve official Functions runtime and ODBC18 vendor signing checks. No blind .NET runtime/framework replacement inside vendor Functions image. Vendor-owned unresolved findings require supported upstream fixes and applicability review.
- Root-own application files for both API images, preserve non-root UID 10001 and writable demo data directory only. Disable Python bytecode writes. Test code immutability and capability-drop/no-new-privileges for API smoke. Preserve Functions vendor host requirements and disabled timer; actual Azure platform hardening remains IT-dependent.
- Existing Python/Node dependency resolution, locked artifacts and audits retained; no speculative application dependency upgrades because the observed high/critical inventory is OS/vendor dominated and prior application dependency policy passed.
- Each new exact-commit image has a mandatory CI job: verify package inventory and image ID; create CycloneDX SBOM, Grype JSON and package-level triage; exercise actual local disabled Functions startup/restart; fail on remaining high, critical or unknown matches. Report artifacts retained on failure. The final release gate cannot succeed if these jobs fail. Offline review receipt requires new scan jobs/artifacts. No waiver or automated exception mechanism.
- Full Foundation CI plus scale, concurrent ingestion/agent replay and interrupted lease rehearsal, unchanged load threshold, disposable SQL and backup/restore verification. Prior successes do not prove patched runtime success.

## Acceptance and unresolved disposition

For every scanner match retain image ID, CVE, installed package/version, vendor fix state, recommended fixed version, actual post-build version, applicable advisory, runtime exposure assessment, remediation test and reviewer. Compare baseline versus new scan on consistent scanner database/version and record database date; avoid false comparison if DB changes. Review unknown severity. Maintain independent security review and evidence in private storage. If any high/critical/unknown finding remains, release remains blocked; an independently authorized security exception would require a separately reviewed governance change, not a fabricated approval or lowered threshold. Do not replace official Functions host libraries manually. If no supported fix exists, seek Microsoft-supported base update or approved architecture decision; do not activate a blocked image.

Fresh build, scans, SBOM creation, security gate and regression results are pending until actual CI completes. Actual PTC environment access, repository privacy, IT acceptance, identity/network integration, UAT and human release authority remain outstanding.
