# ADR 0004: Keep repository-key tooling out of the private API runtime

**Status:** Candidate, human/security review required.

PR #66's exact-image scan found 116 high/critical matches in the Debian 13 API, including 31 libcurl and seven GnuPG-component matches; the build log showed that repository key retrieval installed curl and GnuPG, but purging the top-level packages left their transitive packages installed. Debian 13 alone did not clear the security gate.

Use an intermediate stage on the same digest-pinned Python base to download the official repository key and verify its pinned primary fingerprint and expected distribution. Copy only the dearmored key, checksum and version marker into the final API build. Use APT's authenticated repositories and install only the declared ODBC/runtime requirements. Do not autoremove, hand-delete runtime libraries, replace vendor host assemblies, or alter the security gate. The ordinary application remains nonroot, disabled by default and without embedded fixtures. The Functions runtime remains on its official Microsoft base; if already configured, use its vendor ODBC installation. No vendor-host surgery.

Check the exact resulting API image has no curl/gpg/dirmngr commands. Both exact review image IDs must successfully connect through Microsoft ODBC Driver 18 to an isolated, disposable SQL Server instance, with a constant SELECT only. The test uses generated local credentials, internal Docker network and local self-signed certificate (not a production TLS configuration); no Azure/Entra/SharePoint credentials or client records. Keep the app disabled. Capture the receipt in the hashed private review bundle and reject wrong image IDs, omitted tests, false results or claims of live validation. CI scan remains fail-closed.

This is a targeted package-minimization candidate, not a vulnerability-fix guarantee or an Azure acceptance result. Rebuild, check exact image findings and confirm approval independently.
