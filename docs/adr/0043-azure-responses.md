# 0043 · Bounded Azure Responses planner

Proposed for internal synthetic evaluation. Extends [0032](0032-agent-operations.md) and [0041](0041-operator-conversation.md). [Verification](../uat/azure-responses.md)

## Decision

Use one v1 Responses request per explicit investigation or shift ranking. The model can organize reads and propose the operator's next check. It has no case, equipment or release command. The same local calculation engine renders every figure and source. The application owns the dialogue. An unsupported answer, instruction, extra call, duplicate field, omitted requested topic or ineligible follow-up results in a local plan. There is no retry or automatic switch to a different credential.

Server-side intent recognition reduces each question to ordered concepts. Send only those concepts, prior check names, boolean signals and allowable options alongside fixed instructions. Use strict function arguments, no parallel calls and store=false. Keep raw questions, counts, tags, equipment, timestamps and sources local to the application. No provider conversation identifier or persisted transcript is required. Provider processing and service logging still require review before any real data use.

The local planner may read three complementary checks. It distinguishes distinct stops from affected hours, compares weighted rates, and checks same-hour co-occurrence without inferring cause. The snapshot covers the role, equipment, time, reports, aggregates, mapping and handover. A new read after model processing rejects outdated evidence. A hash is for freshness only. The demo role picker and origin check provide no real authentication. Keep this capability isolated.

## Consequences

Restricted language coverage trades open-ended fluency for auditable answers. Clarify unsupported questions. Retain local rules when offline. The rolling call guard spans both Azure paths in one process. Restarts, multiple processes and separate evaluations have separate counters. Cost alerts and request counts cannot enforce a monetary budget. Require cost approval and isolated access. No database, role or deployment changes. Live connectivity, language quality, latency, permission boundaries and cost under load remain separate validation steps.
