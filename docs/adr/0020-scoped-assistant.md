# 0020 • Scoped workspace assistant

## Decision

Keep the operational source of truth in the existing versioned APIs. Introduce an in-browser coordinator for synthetic QA only. The workspace uses fragment routes so the existing static container can serve direct module links. Filters and case identifiers stay in memory. Changing machine, range, persona or refresh resets conversation state.

The assistant interprets short English requests with domain rules and nearest-neighbor classification over local examples. Optional user-selected browser inference is limited to a preinstalled model and an allowlisted read intent. No server API keys, remote inference, implicit installation or tenant setup. The model receives the question and generic examples only. The UI ignores generated prose, numbers, tools, URLs and mutation suggestions.

Only application code selects paths, equipment IDs and parameters. Scope comes from the workspace inventory and server authorization. Reported quantities, denominators, hourly evaluations, observations, evidence and decisions stay server-owned. Responses use predefined text with scoped results. No free-form model recommendations. A user can explicitly request a draft, then confirm a manual case through the existing command flow. Existing assignment, evidence, version, replay, origin, review and escalation rules remain in force. No new API or production permissions.

## Consequences

The local assistant handles a bounded vocabulary and can ask for clarification. It provides an internal workflow to exercise before access to a real tenant. Private and partial-scope profiles keep their existing restricted evidence surfaces. The approved authenticated Copilot Studio solution, delegated connector, client procedures, live reports and tenant acceptance remain separate gates under WA-025.
