# WA-034 / WA-036 / WA-037: native evidence validation follow-up

## Native evidence isolation
The verified router now refuses *all* legacy case, guidance, configuration, library, and metric reads and writes for equipment with active native evidence; this also covers pre-existing synthetic case IDs. The scope check precedes the native check. Existing private-dev route removal and no domain mutations are unchanged. Native percentage display retains the six-decimal source precision; equipment changes clear stale feedback.

A native browser regression uses invented source workbooks and a disposable migrated database. A test-only Vite configuration substitutes the external MSAL identity provider, while the actual auth request adapter, server JWT verification, database, dashboard and Copilot evidence endpoint run normally. The test token is ephemeral; no tenant claims are obtained from Microsoft. No alias in the ordinary production bundle. The test covers equipment scope, anonymous denial, source rates, missing windows, legacy route isolation, redacted model projection, equipment switching, refresh and mobile width.

Run locally: `bash qa/run_native_browser.sh` (Playwright Chromium already installed). CI runs the fixture within the existing browser job. This does not prove live Entra or Copilot Studio operation.

## Candidate security hold (PR #65, run 50002761969)
All 11 engineering jobs completed successfully. Three exact-image security jobs failed; release gate skipped. Grype 0.110.0 findings were:

| Image | Critical | High | Matches with fixed versions |
|---|---:|---:|---:|
| Synthetic API | 2 | 59 | 0 |
| Private API | 13 | 100 | 0 |
| Private Functions | 35 | 217 | 5 |

Counts are scanner matches, not unique CVEs. The five fixed-version matches are vendor-host ASP.NET dependencies (Microsoft.AspNetCore.Mvc.Core, Microsoft.AspNetCore.Mvc.Formatters.Json, Microsoft.AspNetCore.Mvc.NewtonsoftJson; GHSA-c35g-x539-955v and GHSA-ffhp-5cmr-mj35). Acquire supported patched Microsoft Functions runtime images and rescan; do not hand-replace vendor host assemblies or relax the gate. The remaining matches require vendor advisories / per-finding review; there is no automatic exception.

Build the next private API candidate from the explicit Python 3.12 slim Debian 13 base, using the existing distributor-signature and ODBC 18 checks, package refresh and digest-pinned release script. Microsoft publishes ODBC 18 packages for Debian 13 (https://learn.microsoft.com/en-us/sql/connect/odbc/download-odbc-driver-for-sql-server). This is an isolated candidate change, not a claim of vulnerability reduction or successful Azure connection. Existing Functions host channel is unchanged. Confirm candidate build, SBOM, scan, ODBC smoke, and private connectivity before adoption. No severity downgrade, exception, unreviewed OS upgrade in-place or production activation is permitted.

The private source-owner reconciliation, historical coverage, approved targets, Quality VI events, MTBF event grouping, troubleshooting library and actual tenant/network validation remain separate client-dependent work. No synthetic replacement data is authorized.
