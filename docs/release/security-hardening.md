# Chunk 23 — Security remediation and release hardening
**P0 security hold.** Separate stacked remediation branch; original #60 and original image artifacts remain untouched. #61 rehearsal run 49459621965 completed: 32 tests passed, disabled Functions host boot/restart and anonymous denial passed with local Azurite. This validates the old host locally, not real Azure.

## Evidence and remediation rationale
Frozen image match counts and available fixed versions from that run:

| Image | Critical | High | Matches with fixed version |
|---|---:|---:|---:|
| Synthetic API | 0 | 89 | 31 |
| Private API | 19 | 122 | 23 |
| Private Functions | 26 | 195 | 9 |

These are scanner matches, not unique CVEs or a finding-by-finding applicability determination. The full scan and triage artifacts contain CVE, package, installed version and fix availability. Prioritize curl/libcurl, libc, OpenSSL and SQLite; Functions also contains vendor-managed .NET dependencies, for which the supported Microsoft image is the remediation channel. Do not manually delete or replace Functions host assemblies. No Python or npm high/critical findings were reported by prior dependency checks; do not invent unsupported application dependency upgrades.

Changes: retain supported Debian major versions and official Microsoft Functions v4 Python 3.12 channel; existing package scripts pull current vendor base images and pin resolved digests per artifact. Refresh installed OS packages from configured signed repositories using apt upgrade (allow needed new dependencies, no dist-upgrade, insecure repository, automatic dependency removal or forced distro transition). API-only remove curl/gnupg when introduced solely by ODBC setup, not present in base; do not remove vendor host packages. Root-owned, non-writable application tree for both nonroot API images; synthetic state remains writable in /data. Preserve ODBC 18, disabled private app startup/timer, existing lock and inventory validation. This is an initial supported remediation attempt; actual reduction requires new scans. Vendor or Debian fixes may not exist for every match. Review exact package/CVE and vendor advisories before further targeted remediation; no blanket exceptions or claims of full mitigation.

## CI enforcement
Foundation CI now rebuilds candidate containers, runs existing lint/type, Python, SQL Server, browser, performance, dependency and secret checks plus scale/concurrency/recovery QA. Three security matrix jobs download the exact new bundles, verify commit, checksums and image IDs, produce CycloneDX SBOMs, scan images with Grype, generate package/CVE/fix triage and enforce zero high/critical matches, including unfixed ones. Missing report/SBOM, scanner error, wrong image identity or unsupported severity fail closed. Functions boot and restart with temporary local Azurite storage and disabled mode; real Azure unavailable. The aggregate release-gate depends on all scan jobs. Offline receipt also requires the three job names and artifacts. Reports are uploaded even on policy failure; no successful release gate inferred from successful scan execution. Review unknown severities, scanner DB freshness, exact image digest, applicable vendor guidance and provenance before activation. SBOM records software components; not a signature or formal attestation. A future exception would require documented per-CVE applicability, evidence, compensating controls, expiration and independent PTC security approval; no exception mechanism or approval is implemented now.

## Authentication/API review
Existing EntraVerifier pins tenant/issuer/audience, validates RS256 signature and required time claims, blocks token-supplied key URLs, requires delegated scope, allowed client and server-owned role/equipment grants. Verified router scopes reads to allowed equipment, enforces case authorization, strips write and guidance paths in private mode, and does not mount demo router. Existing negative token, role, scope and private activation tests rerun; no auth bypass, relaxed permissions or new write routes. Local smoke verifies Functions authorization. Actual tenant tokens, cross-tenant access, network ingress policy, rate limits and penetration testing remain IT-dependent. No security approval or production SLA inferred.

## Release decision
The new branch is a remediation candidate, not an approved release. Keep original baseline, inspect the actual new image reports, compare findings and resolve supported fixes; keep unfixed high/critical findings blocked until a separately authorized review and change. Do not merge or activate. Real PTC access, private network/storage/identity, datasets, Copilot validation, approved library, UAT and signed change approval still required.
