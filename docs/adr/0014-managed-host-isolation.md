# ADR 0014 — Isolate managed Functions in the review template

Proposed for WA-031 and WA-037. Extends [ADR 0012](0012-managed-functions-security-alternative.md).
No change to running resources, access, polling or approvals.

The excluded custom image could still be selected through a template input.
Remove that input, the Functions registry settings and the ingestion identity's
registry pull grant. Retain only managed Linux Python 3.12 for Functions.
Keep the API's separate registry access. Omit the retired Functions image
parameter from private parameter files. Verify existing grants separately.
Removing an assignment from a template does not revoke existing access.

Both sites deny FTP and SCM basic publishing credentials, disable remote
debugging and require HTTPS and TLS 1.2 for site and SCM. Both compiled ARM
artifacts must pass the template checks during paired candidate verification.
These checks match this Bicep compiler's expressions. Review any compiler
output changes before accepting new syntax. Verify effective runtime policy,
admin endpoint isolation, identity, driver and network in a separately
authorized private environment. No hosted compatibility or security claim.

Retain every custom image build, host test, inventory and scan as review
evidence. The image stays quarantined. Any unknown, high or critical match
blocks image policy. Reject suppressed matches and invalid scanner databases.
Keep all previous requirements for vendor updates, a clean rebuild,
independent security review and business acceptance.

Rollback by reverting the draft before merge. Discard its artifacts and
repeat the review. Keep the custom image blocked. No migration or live undo.

References
- [Microsoft publishing controls](https://learn.microsoft.com/azure/app-service/configure-basic-auth-disable)
- [Functions security](https://learn.microsoft.com/azure/azure-functions/security-concepts)
