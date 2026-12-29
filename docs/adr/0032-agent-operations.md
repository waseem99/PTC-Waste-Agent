# 0032 · Synthetic agent operations and optional Azure ranking

The Azure transport and planning scope are updated in [0043](0043-azure-responses.md).

Proposed for internal rehearsal. Extends [adaptive review](0031-adaptive-review.md). See the [acceptance procedure](../uat/agent-operations.md).

## Decision

Keep the shift calculation, source selection, eligibility checks, recommendation text and case commands in application code. Give an optional model one choice among read-only evidence checks already allowed by the current plan. A missing dependency, invalid output or provider failure retains the deterministic plan. The comparison in Planner shows both first choices. Configured availability alone says nothing about connectivity or model quality.

Operator mode recognises additional observation patterns, questions about evidence, uncertain answers and requests to return to a measured case. An observation fills a draft against a specific saved case version. Confirmation and independent review remain separate. The link to the interrupted case lasts only in that console session. Changing role or clearing the conversation clears it. The decision tree reflects the published edition, disqualifying evidence and recorded exclusions. A failed check can suggest an alternative for review. It cannot execute it.

## Evidence and decisions

- Each line uses the latest 16 consecutive hourly reports, comparing two eight-hour windows. A match requires the same positive tag in waste and independent inspection data during an hour above the preceding window's weighted waste rate. Show whether an unplanned stop overlaps that hour. A shared signal requires at least two machines with that tag at the same time, with complete aligned evidence across all four. Missing evidence withholds comparison. Co-occurrence cannot establish a cause.
- Prioritise exceptions, gaps, then open recurrence and eligible source checks. The observation window covers two to six consecutive comparable reports after an action. Require improvement in the targeted and overall rates, no other defect increase and the applicable threshold. Flag recurrence and failed checks. Insufficient follow-up remains pending. Formal human verification keeps its existing two-report rule.
- Rehearse a candidate library against up to 16 recent reports for its equipment. Compare initial paths before operator event input, parameter changes, affected saved sessions, unknown tags and conflicting definitions. Skip unusable evidence. This staging snapshot cannot prove that an intervention would have worked. Preserve pinned editions and publication review.
- A separate process can save advisory handovers without a browser. Each transaction writes only versioned observations and audit events in the disposable synthetic database. Identical assessments within one UTC hour are suppressed. Supervisors can review the six most recent per line. Operators see current scoped work only. The view polls while visible. Historical snapshots are distinguished from current evidence. Storage grows until the disposable database is retired.

## Provider boundary

The synthetic backend defaults to rules unless explicitly configured. Azure uses HTTPS chat completions with either managed identity or a server-injected key. The only variable evidence sent is a set of flags, approved focus labels and eligible tool names. No workbook, identifiers, metrics, free text, credentials in prompts or direct database access. The adapter accepts exactly one eligible empty-argument call. Reject prose, refusals, malformed or duplicate fields, redirects and oversized replies. Replay, normal reads and background observation make no Azure calls. No open-ended model conversation, automatic case mutation, equipment control or product release.

Use an isolated test environment with restricted access. Demo roles are simulated. Real access requires identity, data handling and cost approval before any live testing. No real report, procedure acceptance, model result or production approval is implied.

## Reversal

No schema change or new cloud resources. Stop the optional process and remove provider configuration. For a full rehearsal reset, use the earlier application and its matching disposable database. Preserve independent evidence separately when necessary.
