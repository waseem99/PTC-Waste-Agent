# ADR 0005 — Evaluate Azure Linux 3.0 for the two API images

**Status:** Experiment only; no release change or cloud authorization. WA-037.

The verified PR #67 scans found 61 synthetic API, 77 private API and 252 Functions high/critical matches. Neither API report identified a fixed version; the official Functions host has five matches with indicated fixed versions in three vendor-managed assembly groups. The two API critical matches are in an essential Debian Perl package: deleting distribution-managed libraries or altering scanner thresholds is not an acceptable remedy.

Consider Microsoft's Azure Linux Python 3.12 base on Azure Linux 3.0, which supports ODBC Driver 18 using its native signed package repository:
- [Azure Linux Python registry](https://mcr.microsoft.com/en-us/artifact/mar/azurelinux/base/python/tags)
- [Microsoft ODBC Linux installation](https://learn.microsoft.com/en-us/sql/connect/odbc/linux-mac/installing-the-microsoft-odbc-driver-for-sql-server)
- [Supported Microsoft Functions container guidance](https://learn.microsoft.com/en-us/azure/azure-functions/functions-how-to-custom-container)

A separate CI study builds synthetic and private API variants from independently resolved base digest, locked application dependencies and the same committed synthetic source, with application Python 3.12 and non-root execution. Native package managers must retain signed repositories and the shared library loader must resolve all ODBC dependencies. No fixtures in the private target, disabled startup, disposable SQL connectivity; synthetic target returns known 4.666667% KPI and health/UI. Audit Python/npm locks, verify exact installed versions, retain RPM inventories, perform SBOM and exact-image scan with existing policy. Archive scan and smoke receipts as study evidence only; no image archives are published or promoted. Nothing changes the original Foundation CI, release Dockerfiles, validation schema or promotion gate.

Before selecting the new base: compare both studies to independently verified PR #67 data, check scanner support for Azure Linux RPMs and absence of unknown/unclassified distribution, check Python/ODBC and regression evidence, review the supported servicing lifecycle with IT; rerun full build/security/release tests on a dedicated implementation PR if selected. Report a failed build or scanner coverage defect as failure, never as a clean scan. Stay on an official Microsoft Functions host and raise unresolved host assemblies with vendor support; never replace assemblies or disable gate checks.

Azure sandbox itself is not provided yet. Proceed only with a private Codistan sandbox reviewed by a human, no client records/secrets, and no public endpoints.
