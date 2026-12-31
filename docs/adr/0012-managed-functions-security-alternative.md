# ADR 0012 — managed Functions package review

Status: proposed; review-only. WA-037, WA-031, WA-033. No deployment approval.

## Observed security gate

Foundation CI 50759512583, head d0301e430879b9840a224e01be40bc3353c10c3b:
- Private Functions image (exact image ID in security artifact) built, booted and
  restarted in a disposable disabled host, but the Grype security gate FAILED:
  38 critical + 220 high matches, 391 medium, 18 unknown. Counts are scanner
  matches, not necessarily unique vulnerabilities.
- 1,586 of 1,598 total matches belonged to Debian 12 packages; the other
  matches included vendor runtime/extension dependencies. Seven high/critical
  matches reported fixes, all embedded in Microsoft host/extension contents
  (including Windows-only payloads). These paths require vendor remediation
  or formal applicability review; no exclusions, manual DLL replacement or
  dependency downgrades. The latest supported base was pulled and signed OS
  repositories upgraded in the candidate build.
- Private API exact image gate PASSED: zero high, critical or unknown matches.
  The full custom Functions image remains on HOLD. Never treat a different
  package or fixture scan as proof that this image is safe.

## Decision

Keep the existing custom Functions image build/scanner and the full legacy
release gate unchanged. In parallel, build a disabled immutable Python ZIP
for Microsoft-managed Azure Functions (Linux, Python 3.12). Microsoft documents
code-only hosting and locally built site-packages; native dependencies/ODBC 18
availability and platform security must still be proven privately.
References:
- https://learn.microsoft.com/en-us/azure/azure-functions/container-concepts
- https://learn.microsoft.com/en-us/azure/azure-functions/python-build-options
- https://learn.microsoft.com/en-us/azure/azure-functions/supported-languages (ODBC 18 support for Python 3.11 and later; actual host still needs validation)

Do not switch to preview worker-only Flex Consumption containers: their
documented preview Python versions differ from the current 3.12 stack.
No invented support claim or automatic change of hosting plan.

The managed package receives its own exact inventory, wheel checksums,
Python audit, SBOM and unsuppressed scanner policy. Smoke runs with the
verified API image as a local Linux/ODBC fixture against disposable SQL
Server, not Azure. A previous fixture may be used only if its run, commit,
manifest, scan, coverage and dependency input bytes verify; the package is
always rebuilt from the candidate's source. Foundation CI also calls the
same workflow using the current run's fixture; no expiring frozen artifact
is required for that future route. All smoke and gate receipts identify
candidate and fixture separately and prohibit claims of host/security or
deployment authorization. No credentials, PTC data or tenant calls.

## Before any authorized private rehearsal

1. Obtain IT approval for Microsoft-managed Functions code hosting in the
   chosen networking/plan configuration. Confirm platform vulnerability
   responsibility, remediation evidence and approved OS/runtime support.
2. Confirm Driver 18, Python 3.12, bindings, extension versions, storage
   identity/private endpoints and exact dependency inventory in the real
   managed host. The immutable review ZIP remains deliberately disabled,
   including under private-dev/mock settings; it is NOT a deployable release.
3. Reconcile actual source data formats, timestamps, quality mapping and MTBF
   policy; assess live SQL/Graph/Entra and Copilot with approved identities.
4. Require separate security review, reviewed release package and UAT,
   including rollback, before requesting any deployment. No scan exclusions.

Rollback: revert this draft study; existing custom image gate remains
mandatory and blocked. No schema migration, resources, permissions or
application activation changed.
