# Copilot Studio integration blueprint (WA-025)
No deployed agent or importable managed solution is claimed. connector.swagger.json is a review-only Swagger 2.0 custom connector definition and topics.json is a structured maker specification, not executable Copilot topic YAML. Use only synthetic sandbox with authorized tenant testing.

## Maker steps after IT authorization
1. In a private development Power Platform environment create an unmanaged solution; include two agents/topics, custom connector, connection references and environment variables for approved API host/tenant/application IDs. Configure authenticated channel using Microsoft Entra ID; do not share maker credentials or connections.
2. Replace example.invalid and REPLACE-TENANT/API placeholders in a private copy of the connector; register delegated API permission Waste.Access and approved connector client application. Configure OAuth 2.0 authorization code flow, connector redirect URL and per-user connections. Store secret in approved platform configuration, never in source. Validate connector tokens against backend expected issuer, aud, azp, scope, roles and server equipment grants. No service-account impersonation fallback.
3. Wire Waste Agent evidence/queue actions and Technical Agent context/advance actions as specified in topics.json. Use case_id, versions and stable command keys; ask explicit confirmation for each mutation. Only structured backend responses are guidance. Unknown or withdrawn procedure => human review. No case approval/closure tool exposed to Copilot. Dashboard reviewer remains independent.
4. Test with distinct authorized and unauthorized users, expired token, wrong audience/role and cross-equipment requests, replay/conflict, missing procedure and escalation. Confirm end-user identity, not maker, reaches API. Do not publish until all tenant tests pass.
5. Export solution using approved Power Platform CLI/maker portal with connection references and environment variable definitions (without live values/secrets). Store private artifact, import into authorized test environment and repeat smoke tests. Managed solution promotion and production release require human sign-off.

## Local contract
Authenticated sandbox routes /api/v1/verified/*; bearer access token required. Synthetic SQLite remains default; SQL Server compatibility opt-in local only. MSAL browser uses per-user delegated access token in memory. No production credentials, agent solution, or actual tenant call in CI.

## Consolidated safety boundary
Use only the four paths in the Swagger file. The Copilot queue excludes arbitrary summaries; guidance exposes only current prompt, structured choices and recommendation, never human transcript or historical instructions. Dashboard APIs retain authorized human audit history. Mutation requires a strict boolean confirmed=true plus server-side role, scope, state and idempotency checks. The boolean is a topic UX contract, not cryptographic evidence of human intent. Latest withdrawn procedure does not fall back to an older approved version for new sessions. Actual channel policy must disable autonomous mutation and be validated in the authorized tenant.

## Private-development read-only boundary
In APP_MODE=private-dev, only the evidence and investigation queue tools are enabled. The preflight connector CLI defaults to removing both guidance operations from the private-dev connector copy; no agent guidance or mutations until a later approved release. Retain the full connector template for synthetic regression only. Actual solution import/export, private API connectivity and delegated user identity propagation require authorized Power Platform tenant testing. See docs/integration/private-activation.md.

## Native evidence
ReadNativeWasteEvidence is a verified, equipment-scoped, bounded read-only operation for native waste and machine-state evidence. It reports coverage, denominators and recorded state durations without treating flags as MTBF, catalogue entries as events or partial tags as whole rejects. The model view does not include raw tag labels or notes. Do not use the legacy metrics/action topics for native equipment. No deployed connector or agent is claimed.

Before publishing, run the [P1 prompt matrix](../docs/uat/p1-validation.md) with actual authenticated users and capture answers/tool traces privately. Local API tests validate evidence, state and permitted outputs; they do not execute Copilot natural-language generation or prove its hallucination rate.
