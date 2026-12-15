# Chunk 27 — residual security and IT coordination
**NO-GO — no risk acceptance or release freeze.** Reviewed actual scan ZIP contents from run 49464615240 against the SHA-256 hashes in gate.json. Exact reviewed candidate a31a94a8c588af084631dacfff796eab1f104655. All three findings/SBOM file hashes matched. Register: 438 scanner match rows for review (369 high/critical + 69 unknown), 367 distinct image/package/version/advisory combinations among high/critical. No finding has been approved, suppressed, or assessed as non-exploitable. The user-facing CSV register was generated from these scan records, not from invented CVE lists.

## Five fixable scanner matches
| Vendor package | Installed | Fixed version per advisory | Location | Matches |
|---|---|---|---|---:|
| Microsoft.AspNetCore.Mvc.Core | 2.3.0 | 2.3.15 | Microsoft Functions extension bundle 4.41.4 dependency inventories | 2 |
| Microsoft.AspNetCore.Mvc.Formatters.Json | 2.3.0 | 2.3.15 | Same vendor bundle dependency inventories | 2 |
| Microsoft.AspNetCore.Mvc.NewtonsoftJson | 10.0.0 | 10.0.16 | Functions host dependency inventory and DLL | 1 |

Microsoft's December 8 advisories confirm the applicable package versions:
- https://github.com/dotnet/aspnetcore/security/advisories/GHSA-c35g-x539-955v (CVE-2026-133298)
- https://github.com/advisories/GHSA-ffhp-5cmr-mj35 (CVE-2026-133292)

Both concern denial of service. These findings are from vendor-managed runtime/extension packages, not direct Python dependencies. Presence in an inventory is not proof of a reachable vulnerable path; do not assume non-exploitability. Public Functions host and extension release pages did not establish a patched, supported Python 3.12 Functions container with all three fixes. Review https://github.com/Azure/azure-functions-extension-bundles/releases and https://github.com/Azure/azure-functions-host/releases and obtain Microsoft confirmation of the exact supported patched image digest/bundle; verify in a fresh SBOM and scan. No manual DLL replacement, preview substitution, bundle deletion, or scanner waiver. Current build continues to pull the official v4 Python 3.12 base, resolve and record its digest, and apply signed OS updates. New CI can test whether an updated vendor image is available, not prove a fix in advance. Actual fix closure remains blocked until verified.

## Other findings and exception workflow
364 high/critical matches had no fixed version listed by Grype; 69 unknown severity matches also require classification. No blanket conclusion about vendor patch availability, applicability or exploitability. Review per image, package, version, CVE, vendor advisory and actual exposure. Evaluate private ingress, authorized roles, nonroot API, network controls, disabled functionality and monitoring; none constitutes an automatic waiver. Where applicable and supported patches unavailable, IT/security must document the rationale, verified compensating controls, owner, residual risk, evidence, expiry, retest plan, independent approval reference and exact image digest in the private register. Exception request and acceptance are separate; zero requests/approvals presently. CI zero-high/critical gate remains unchanged.

## Confirmed rehearsal evidence flaw and corrective action
The downloaded host.json contained three GitHub masking commands before its JSON body. They included short-lived isolated Azurite/Functions test credentials, not PTC/Azure credentials; the rehearsal process removed its temporary containers/network and secret files. The final JSON line confirmed boot/restart and anonymous denial, but the full file was invalid JSON. PR #63 now redirects mask commands away from stdout and validates exact JSON schema in the host smoke step. Fresh CI is needed to verify the correction. Old evidence remains for audit, not clean JSON acceptance. Do not copy or redistribute local credential lines.

## IT dependencies and owners
Use the handover checklist. Request private repo and review gates; Azure SQL, Functions, ACR, storage and private network access; Entra and read-only Graph/SharePoint grants; Copilot Studio license and dev environment; source schemas, five months data, approved master list and library; named IT/security, DBA, data/SME, Power Platform, QA and business owners. Confirm target change window with PTC; 27 December 2026 is the prior project target, not a confirmed deployment slot. No client contact, access grant, sign-off, license allocation or schedule confirmed through this review.

No feature development, merge, live deployment or exception approval. Preserve original frozen #60, and retain reviewed #63 SHA as evidence baseline; any newer commit requires exact-commit validation.
