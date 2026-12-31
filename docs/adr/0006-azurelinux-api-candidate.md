# ADR 0006 — Select Azure Linux for the next review-only API candidate

**Status:** Proposed, human review and full candidate CI required. WA-037; follow-up to ADR 0005.

Verified decision evidence: PR #68 commit `068e2f37a1b8dc9715d1009d0d195c4f623e1e23`, [study run 50226008964](https://github.com/waseem99/PTC-Waste-Agent/actions/runs/50226008964). The exact trial synthetic API `sha256:cd8e4badd74677ce93a6460882c41413d818fd76450529e3d3edf82a33cd58cf` passed health, demo/UI, deterministic KPI and installed Python lock check. Private API `sha256:2c01cd797ff4dc8499ffe55e7832071176116f0e137c80abfb0a833a9d41424e` passed disabled startup, nonroot, fixture omission, exact lock and ODBC 18 connection to disposable SQL Server. Both had zero high/critical and zero unknown matches (five medium, one low each). Scanner detected Azure Linux 3.0 with valid Microsoft OVAL provider. All 88 synthetic and 92 private installed RPM names (excluding public RPM signing-key metadata) were in their respective CycloneDX SBOMs. These are measured scanner findings on specific study images, not a guarantee of absence of vulnerabilities.

| Role | PR #67 high/critical | Azure Linux study |
|---|---:|---:|
| Synthetic API | 61 | 0 |
| Private API | 77 | 0 |
| Functions host | 252 | Not part of study |

Select the same supported official Azure Linux 3.0 Python 3.12 base for both API Dockerfiles, native signed repositories and runtime ODBC package, virtual environment, unchanged app modes, numeric nonroot user and fixtures separation. On Azure Linux, curl and GnuPG components are present in the vendor distribution/tooling. Do not add external key retrieval tooling, disable package signatures or hand-delete vendor components; the previous Debian-specific absence assertion is replaced by explicit distribution verification, existing runtime safety assertions and mandatory scan coverage. All exact-image gates retain the high/critical threshold, unknown severity flag and human review requirement. Require installed RPM-name inventory from exact image and fail if scanner reports a different distribution, invalid/missing Mariner feed, or any missing installed RPM package name from SBOM. SBOM name coverage is supplementary, not proof of package version accuracy or exploitability.

Rebuild and re-run all engineering, browser, lock, SQL/Functions startup, dependency audit, rollback, exact-image SBOM/scan and release-gate jobs using normal candidate pipeline. Manifest continues hash-binding all files. Retain prior candidates for rollback review. No deploy/merge from this PR.

## Microsoft Functions host escalation

PR #67 Microsoft-managed Functions container remains on the supported official base and its 252 high/critical matches require further supported fixes/security review; do not patch host assemblies manually. The scanner's five fixed-version matches map to:
- [CVE-2026-133298](https://github.com/advisories/GHSA-c35g-x539-955v): Microsoft.AspNetCore.Mvc.Core 2.3.0 → advisory patched 2.3.15.
- [CVE-2026-133292](https://github.com/advisories/GHSA-ffhp-5cmr-mj35): Microsoft.AspNetCore.Mvc.Formatters.Json 2.3.0 → 2.3.15; Microsoft.AspNetCore.Mvc.NewtonsoftJson 10.0.0 → 10.0.16.

Request Microsoft-supported patched Functions runtime and extension bundle, and review all remaining distribution advisories with PTC IT. Rebuild and rescan exact image after supported vendor updates. Never use unsupported host patches, scanner ignores or risk acceptance by default. All release remains blocked while any gate is failing. No live Azure sandbox provisioned; separate approval and account required.
