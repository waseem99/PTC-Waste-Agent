# AI-first engineering protocol

1. Select one unblocked WA issue; read its dependencies, architecture and acceptance tests before editing. Create a feature branch and linked PR.
2. Start with a short implementation plan and failing tests or reproducible fixture. Implement the smallest complete vertical slice. Use synthetic fixtures only.
3. Keep React/TypeScript, FastAPI, Python Azure Functions, Azure SQL and Copilot Studio as the proposed stack. Record material changes as ADRs.
4. Do calculations deterministically; preserve data lineage, denominator definitions and metric versions. Unknown is not zero. AI explains approved facts, never fabricates metrics.
5. Every agent mutation requires authenticated identity, scoped authorization, validated state, idempotency and audit. Approved procedures only; require human verification for closure. Never control machinery or product release.
6. Use least privilege; no secrets, production records, customer screenshots or tenant identifiers in Git or AI prompts. Until private, publish generic engineering material only.
7. Run lint, type checks, unit and contract tests, secret scanning, plus targeted security and integration tests. Attach actual command results, UI screenshots (synthetic only), migration and rollback notes to the PR. Do not invent evidence.
8. Human review required before merge and before provisioning, permission changes, production deployment or release. CI must not automatically deploy production.
9. Close an issue only when all acceptance criteria pass and linked evidence is reviewed. Record blockers explicitly; do not mistake mocks for real integration.
10. Work in parallel only on independent issues; update contracts before changing dependent components. Keep roadmap and ADRs current.
