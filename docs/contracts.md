# Generic data and API contracts

Keep shared, versioned contracts here and in the linked architecture decisions. Introduce a shared code package only when multiple adapters need it.

Source adapters normalize observation records, periodic waste reports and machine state intervals. Confirm field mappings, source identity, time zone, report grain, replacement policy and business formulas with authorized source owners before live integration.

Preserve source ID, version/hash, ingestion run, parser version and validation status. Quarantine invalid records; retain last valid state. Use transactional replacement and duplicate-safe imports.

Proposed entities: equipment and defect masters, mappings, schedules, source versions and runs, observation facts, waste reports and tags, machine state intervals, target versions, metric snapshots, investigations, evidence, procedure versions/steps, responses, corrective actions, reviews and audit events.

Metrics: do not duplicate production denominators across defect tags; preserve reported versus computed rates; use weighted aggregation where denominators differ; represent insufficient data as unavailable. MTBF requires approved qualifying failure and operating-time rules. Do not infer a schedule or failure state. Effective-dated targets evaluate complete windows and produce stable dedupe keys.

Versioned REST API /api/v1:
- GET kpis, trends, pareto, mtbf, forecasts, data-status
- GET cases and cases/{id}; POST cases
- GET actions/search (approved procedures only)
- POST cases/{id}/responses, actions, review
- GET/POST/PATCH admin/targets, defects, mappings, procedures

Require role and equipment scope, pagination, structured errors and audit. All writes enforce state and idempotency. Case flow: open → investigating → action recorded → awaiting verification → closed or escalated; failed validation returns to investigation.

Forecasting: chronological split, simple regression or rolling baseline, suppress stale/sparse data. With-action scenarios require explicit assumptions or observed evidence, not causal guarantees. Observed versus projected data distinctly labeled.

G1: [synthetic ingestion, source pointers and diagnostics](ingestion.md). Current facts must join source_heads; historical revisions remain for evidence.

G1: [waste KPI, effective targets and case commands](intelligence.md). All rules remain synthetic until business approval.

G1: [simulated agent topics, decision-tree workflow and tool contracts](agents.md).

## Stop counts and MTBF v2

Synthetic quality retains machine.failure_events as the distinct overlapping
episode count. machine.stop_windows includes rule, overall and hours. Each
summary reports coverage_complete, stops, running_seconds, planned_stop_seconds,
unplanned_stop_seconds, left_unplanned and mtbf_hours. UTC hours have start and
exclusive end timestamps clipped to the selection. For ranges over 24 hours
hours is empty. Incomplete coverage yields null measures. See [ADR 0017](adr/0017-stop-windows.md).
Only human partial-scope review receives the equivalent stop_windows with
source_ids plus provisional daily and shift values. Official native MTBF stays null.

### Synthetic action comparisons

The scoped action outcomes response includes a boolean `baseline_source_current` alongside `post_source_current`. Only compare a reviewed action when the service marks both sources current and the two windows comparable. Historical rows retain their original measurements for audit. A missing flag is unknown. Recurrences count linked cases separately and do not prove an action failed.

## WA-026 • Synthetic operator console

The multi-sheet v3 workbook reader is a separate, offline staging contract. The normalized
action ID, exact (machine, equipment, channel, tag) mapping and reference distribution
are distinct. Keep source rows and hash, report changes by stable key, quarantine all
free text and never publish a private workbook through the demo. The demo accepts only
a bounded, invented vocabulary. Review and publish a version per equipment. Published
versions drive a guided evidence-only rehearsal. Pin the version for saved investigations.
Never advance, close or change a case by voice. Reuse existing case ownership, escalation,
post-action measurement, review and audit. Verify with fixture changes, rejection cases,
a fresh fleet, short and extended history and simulated browser speech.

## WA-024 • Operator reasoning and rehearsal

Plan against the fixed synthetic fleet, then change its evidence. Compare the last two complete three-hour blocks per line, retain ties and ask before selecting an ambiguous line. Hand the selected line, report interval, case, edition and observed evidence to the technical view. Never infer an observation from a question. The optional on-device classifier can suggest only a validated read tool. Keep numeric work and all commands outside the model. Repeat dictation only by explicit opt-in and keep Send manual.

Exercise observation changes and exclusions on a pinned queue. Test every training path against the proposed version before approval and publication. Check for obsolete bases and removed routes. Verify both follow-up sources before using an outcome for history or estimating a difference at the baseline rate. Keep illustrative projections and measured comparisons separate. Rehearse malformed model replies, missing and contradictory data, role changes and cross-line ambiguity without any live connection.

## WA-024 • Shift investigation plan

Rehearse a natural-language request on four synthetic lines, then inject missing coverage, competing signals, a recurrence and recovery. Test independent evidence checks before displaying advice. An opt-in local chat-completions adapter may select only a permitted evidence tool. No free-form model text, supplied calculations, case mutation, equipment command or external data leaves the service. Synthetic reads use the current applied window end and the preceding two eight-hour blocks. Keep the exact UTC scope visible. Reconstruct handover from scoped durable case events and linked training sessions. Keep simulated hours completely separate from persisted cases. Add reference-ledger tests and repeatable multilingual routing benchmarks.

## WA-024 / WA-026 · Continuous technical review

First rehearse a measured synthetic breach, a planner handoff, a disputed sample reading, a correction, a new inspection event and two independent follow-ups. A handoff is a proposal. Keep a single measured case, role, machine, window, report identity, library edition and version through the transition. Never convert exploratory answers into confirmed observations. Persist only explicitly submitted evidence. Stop on unavailable paths, stale reports or contradictions. Test the same limits at the command endpoint. Reuse the approval checks for automatic read-only reassessment. Verify handoff, clarification, recovery and escalation across four lines and three languages with at least 500 multi-turn synthetic scenarios.

### Synthetic adaptive review

The scoped pulse read includes latest (two complete eight-hour waste windows ending at the newest active report, or null). This is independent of the applied selection. The studio read adds advisory branches and comparable case summaries per visible run. No writes or model requests occur on either read. Missing evidence or revision conflicts suspend recommendations. Advisory comparisons never establish causation or authorize actions.

### Synthetic agent operations

GET /api/v1/studio/activity takes one demo role and returns a read-only four-line review, aligned co-observations, recommended checks, and recent scheduled briefings for supervisors. Scheduled work is separately opt-in and records advisory summaries only. The existing explicit shift POST accepts a bounded set of intent hints. The optional Azure adapter may select one eligible check, with no prose, calculations, case identifiers, report data or raw conversation leaving the application. No provider call occurs on GET, in the scheduler or during Azure replay.

### WA-024 · Three-agent training briefing

GET /api/v1/studio/team?role=manager|operator|reviewer is a read-only synthetic fleet snapshot. Return one record per line, with its latest report cutoff, shift bounds in UTC, cumulative observed and conditional projected waste rates, explicitly synthetic severity bands, independent inspection counts by defect, source references, ordered specialist handoffs and applicable published mapping options. Withhold a fleet recommendation for mixed cutoffs or incomplete waste. Never infer a physical channel or permit a case command from a match. The inspection assistant reuses versioned studio steps with explicit confirmation.

A local-only export simulator supplies one closed synthetic hour for the four lines. Each batch requires waste, four quarter-hour quality slots and state coverage per machine. On success commit all three source snapshots and an audit event together. Replays must not duplicate facts. Missing, corrupt, conflicting or out-of-order exports cannot advance the receipt.

The studio pulse may include a quality_check for post-action points. Compare only complete hourly intervals with all four inspection slots and the observed tag. Return the inspection quantities, source IDs and status. Missing observations cannot be interpreted as zero. The badge distinguishes improved waste from a conflicting inspection trend. No automated attestation.

### WA-024 · Proactive shift review

The synthetic team snapshot adds a read-only decision per covered line. It includes triggers, separate waste and inspection leaders, conflict or coverage holds, ranked published hypotheses, a traceable exchange and a conditional outlook. Use aligned, completed intervals. Project additional units and the first hourly crossing for each training band at unchanged pace. Compare a hypothetical future reduction now and after one hour. Withhold future estimates at shift end or before three hours. Include chronological errors where available. Fleet priority uses the same snapshot and never switches an active inspection.

The local advisory monitor records the same decision with its evidence, including revised source and edition context. A recommendation is neither a physical finding nor a command. Studio pulse may include a next review for an unsuccessful intervention. Review only remaining pinned checks, escalate conflicts, and require existing human confirmation, version and audit controls. No new case mutation, external service, provider or schema.

### WA-024 · Operator practice, history and import monitoring

GET /api/v1/studio/practice accepts a synthetic equipment_id, role, one of six named scenarios and the response choice. It returns eight training frames with agent exchanges, rate, projection, missing evidence and next review. No case, configuration, audit or report writes. It uses a fixed practice shift and synthetic edition isolated from case evidence.

The scoped studio GET adds learning groups for visible cases in the same machine, tag, channel, SKU and edition. Count a case once. Require confirmed closure, attested current evidence and lower inspection counts for retained examples. Separate recurrence, failed intervention and inconclusive evidence. Sort reviewed outcomes, show samples and flags, and require the existing separate approval workflow for any procedure revision.

GET /api/v1/studio/imports is a manager/reviewer synthetic read. Return the next expected training hour, aggregate feed coverage, audit receipts and retry state. Only the existing opt-in local training identity may run the offline scheduler against synthetic SQLite. Resolve allowlisted report routes only, keep active published value mappings, validate before atomic ingestion and resume from complete verified receipts. No live portal, file path, credentials, remote scheduler, browser writes or auto-publication.

### WA-024 · Agent command centre

The synthetic studio/team read includes a command summary in the same read transaction as the line briefs. Each line has a recommended next step, case tasks with status, last saved step and verification evidence, and deduplicatable alert keys. Compare shift risks only at aligned cutoffs. Retain all equal leaders. Independent case exceptions remain visible even with missing shift evidence. Reminders use one hour of elapsed UTC since the latest saved investigation interaction, never fixture age. This is an illustrative reminder interval. An acknowledgement is local to a console session and has no business effect.

Only revalidated, scoped, same-edition, channel, SKU and defect history may influence a measured check. Never promote a recurrent or repeatedly failed action from history. Fresh evidence takes precedence. Missing data, conflicts and withdrawn guidance require review. A green verified result needs independent closure and comparable, sustained waste and inspection improvements. Only existing authenticated, versioned commands may change a case. Free text, automatic reviews, handover and notifications have no write capability.

### WA-024 · Continuous factory demonstration

GET /api/v1/studio/factory accepts a fixed synthetic story (recovery, failure, recurrence or watch) and a one-based frame. The guided stories contain eight completed hourly arrivals plus operator and reviewer or escalation checkpoints. Watch contains 24 completed arrivals and no simulated human decisions. Return only generated evidence up to that frame, with its shift briefing, visible training tasks, active case evidence and event history. The training clock starts at 10:00 UTC and uses eight-hour shifts. These projections are separate from workspace settings.

The synthetic SQLite dashboard supplies schema metadata only. Use fresh in-memory fixtures and fixed training personas. No caller-supplied payload, case, actor, path or connection. A frame is repeatable and contains no workspace records. Seek and reset change only the local viewer. No case command endpoint, external data, model, scheduler or deployment is required. The verified API has no demonstration endpoint.

### WA-024 · Adaptive agent investigations

Plan in the existing scoped team read. Reconcile shift and latest observations, forecast crossings, rank simultaneous incidents, then generate bounded specialist questions and reviewed alternatives. Reuse the same projection in operator mode and isolated playback. Test contradictory reports, changing guidance, scoped history, corrections and multiple lines before review.

The command response gains a queue of tied priority groups and per-line inquiry snapshots. Each snapshot binds its role, machine, edition, source evidence, tasks and verified experience. Counts from different feeds stay separate. Same-hour agreement supports inspection only. Hold recommendations on missing or contradictory evidence. Never infer a channel, a measurement, an approved intervention or causality. Only explicit sample, channel and product selections enable scoped advice.

A local conversation may replay a bounded sequence of recognized training observations against an identical snapshot. Do not cache free text or server case contents. Drop stale drafts on evidence change. Real case operations remain exclusively in existing scoped, versioned workflows. No autonomous writes or model access.

### WA-024 · Seeded open shift and decision checks

Plan a stateless eight-hour synthetic shift, an offline export driver and repeatable agent scoring. Check replay, mixed incidents, delayed observations and branching first. Then connect the same read-only agent conversation and compare executed scenarios with independent expectations.

GET /api/v1/studio/open-shift accepts a training seed (1–999999) and up to seven preceding decisions. Each digit advances one hour. Zero observes, 1–4 simulate a D-A response on the corresponding line, 5–8 simulate D-B. Apply a choice only to later hours. Rebuild as of each decision with no future evidence. A pending quality file withholds guidance until a new download. Show only arrived data, receipts, current projections and the comparison against the same seed without responses. No case mutations or supplied file locations.

GET /api/v1/studio/benchmark returns the fixed synthetic suite with separate denominators, errors, counterexamples and calibration results. Both reads are restricted to the synthetic SQLite dashboard. No inference service, live account, timer, machine control, new deployment or shared data writes.

### WA-024 · Predictive review and proactive investigation

Plan a read-only investigation on each existing team read. First compare the fixed forecast with an independent, horizon-specific selector. Then qualify hypotheses and intervention comparisons from the same evidence, show the decision alongside the conversation and exercise replay, challenge and hold behavior.

Known lines add decision.estimate. Preserve forecast, crossing times and existing what-if scenarios as recent-pace references. The selected shift-end estimate reports method, evidence base, validation error and uncertainty when supported. Never apply observation-only calibration to a treated machine, a different data source or an incomplete window. Keep the original decision-rule benchmark independent of the selected projection. Score selected predictions separately against the actual shift end.

Per-machine inquiries add a provisional review with trigger, specialist challenges, competing explanations, evidence gaps and response comparisons. Advisory only. A trigger initiates evidence review without creating a case or advancing a procedure. Missing or disputed evidence, pending case work and unconfirmed scope cannot authorize action. Require explicit physical observations, independent verification and the existing scoped write workflow.

### WA-024 · Operator conversation and inspection

Plan a read-only thread on the existing team and factory reads. Test evidence changes, ambiguous observations and isolated case memory first. Reuse the existing station state machine in both the conversation and a single-question inspection dialog. Show the three specialists' activity and subsequent report assessments alongside the operator's answers.

A measured follow-up requires an already visible task. Only independent verification with current sustained support in both feeds permits verified status. Simulation comparisons are provisional and carry no case authority. Compare previous incidents only for a visible machine, edition, tag, channel, product and station. Withdraw references on recurrence or stale evidence. Refresh the thread on evidence change, discard active answers and never replay an old instruction. No additional write or provider access.

### WA-024 · Synthetic strategy comparison v1

SQLite demo reads only. GET `/api/v1/studio/strategy-lab?seed=109` accepts 1–999999 and returns a completed eight-hour replay for each of observe, immediate, sustained and coordinated. Each includes timestamped decision frames, per-line incremental counts, quality availability, report references, corroborated signals, available actions, one chosen action or a hold, and a separate after-shift episode audit. No submitted commands, saved cases or external calls. The standard Open shift generator remains unchanged.

GET `/api/v1/studio/strategy-benchmark` returns the fixed held-out aggregate, seed interval, version and replay examples. Each strategy uses the same scenario per seed. Score contiguous line/defect episodes once. Report misses, first matching diagnosis latency in report hours with its denominator, unnecessary responses, ineffective responses, weighted waste rate, signed waste units avoided and production cost versus observation. Unknown latency is null. Only the evaluator sees scheduled faults. Scores are synthetic comparisons, never measured savings or closure evidence.

### WA-024 · Azure Responses and assisted shift investigation

For the explicitly configured synthetic demo, the Azure ranking adapter now uses POST /openai/v1/responses. Accept a bare approved resource origin or that origin followed by /openai/v1/. Use managed identity by default, or a key injected at the server. Only strict, completed function calls are consumed. The local adapter keeps its chat protocol.

GET /api/v1/studio/shift provides an opaque snapshot digest tied to role, machine, end time, case memory and read evidence. POST /api/v1/demo/studio/investigate accepts those scope fields, the digest, a bounded question and optional prior topic and reviewed checks. Use the existing explicit local demo gate. No GET, replay, automated refresh or authenticated sandbox may invoke inference. Reconcile the snapshot before and after inference. Reject changed scope or evidence with 409. Only fixed vocabulary, intent, evidence flags and permitted check labels can leave the server. Do not send raw operator text, case data, values, identifiers or reports.

Return a local answer, attributed evidence, a proposed next check, prior-topic continuation, provider status and any hold. A model can organize up to three distinct evidence checks, never change the scope, supply measurements or issue commands. Missing, ambiguous or unsafe requests require clarification, coverage or human review. Quota, identity, transport and invalid provider results fall back to rules without retries. No new persistent state.

### WA-024 · Consolidated synthetic operator acceptance

Use one visible question entry. Shift forecasts always identify the measured shift, its production denominator and source. Rolling evidence and filtered comparisons use their own labelled windows. Never reinterpret a second machine as the first. A repeated next-check request must either advance or state the reason for holding. Expire answers when evidence, authorization or scope changes.

Only an explicitly opted-in, verified synthetic SQLite rehearsal exposes GET /api/v1/verified/studio/shift and POST /api/v1/verified/studio/investigate. The server derives role and actor from the authenticated user. No model, replay or mutation is available on these routes. Use existing case commands for authenticated writes. Private development, partial-scope review and native equipment stay isolated. No expansion of demo access.

A separate opt-in local report observer requires a valid scoped manager identity. Reconcile active completed reports inside a bounded lookback. Preserve exact thresholds, versioned evaluations, one case per breach key and durable evidence for reassessment after a correction or restart. Missing or rejected evidence holds advice. Do not approve, close or operate equipment. No scheduled task is installed.

### Assisted investigation boundaries (WA-024)

For a complete last-hour waste question on the selected machine, return status `hour`, the exact latest completed UTC interval, waste, production and rate from the same snapshot. This is a local lookup with no model call, step or inherited rolling checks. Missing evidence holds. Other unsupported intervals require clarification. A decision reserved for an authorized human must say so explicitly and issue no command. Verify directional claims against the exact window totals. If the evidence fixes all three checks, constrain each tool argument to the corresponding check and offer only compatible follow-ups. Never relax server-side validation. Shift forecasts retain their shift source after a report comparison.

An explicit quantity or rate request across all machines uses the full accessible selection and combined counts. Do not retain the last comparison pair. An explicit count must match the visible scope. Ranking and comparison requests keep their per-machine results.

### WA-024 · General assistant

In the synthetic demo, workspace.assistant_azure indicates configured Azure planning. Only the approved origin may explicitly POST /api/v1/demo/assistant with a question, role, one to four demo equipment IDs, UTC start and end, optional focus, prior check names and evidence snapshot. Use only complete applied windows up to 31 days. No verified, private or native-data route. A change to a continued scope or source returns 409. One turn can request one read-only plan using fixed concepts, prior check names and signal flags only. Never submit raw questions, identifiers, values or notes to an external model.

The response labels accepted, rules fallback, clarification or evidence hold. It includes only locally rendered facts and a recommended human check. A request for another check consumes previously unseen evidence or explicitly holds. Case drafts and approvals stay outside this tool. The existing deterministic report engine handles precise filters, simulations and unsupported periods.

A follow-up asking why a volume leader was selected compares its waste count with the next highest total and reads unused supporting evidence when available. An explicit request for a particular measure keeps that measure. A single-machine review must not invent a comparator.

### WA-024 / WA-026 · Continuous investigation

Only in the local synthetic router, POST `/api/v1/demo/studio/coordinate` accepts an explicit operator turn with role, equipment, current inquiry snapshot, optional case, question, topic and prior checks. The same origin, header, write flag, provider and SQLite restrictions apply as for general review. The response carries a constrained investigation topic, supporting check and handoff strategy with the unchanged case and snapshot. No model text, measurements, identifiers or transcript leave the service for planning. No mutation. A stale snapshot or role-inaccessible case prevents advice. Human verification stays in the existing case workflow.

With quarter-hour detail requested, quality.machine.timeline contains UTC start/end, state, seconds and contributing source IDs for contiguous machine states clipped to the request. Unknown coverage returns null. The team command adds case start and sample to scoped tasks, and a mean observed reduction against baseline to earlier verified, matched interventions. A scenario remains illustrative.

### WA-026 / WA-027 · Private rehearsal service

A separately started service under /api/v1/reference accepts an authenticated, named
review identity and gateway credential from the trusted proxy. It never accepts a
demo persona as authorization. State is read-only on GET. POST requires the exact
configured origin, review intent, revision and unique operation ID. Commands stage
bounded single-sheet workbooks, compare, accept for rehearsal, start a scoped
investigation, record checks and simulate outcomes. A different reviewer must
confirm a rehearsal outcome. No release, machine, operational case or model tool
is exposed. All data remains separate from the demo database and general assistant.

### Guided correction (WA-024)

On POST `/api/v1/reference/change`, only the owner of the current deviation
can confirm the pinned action with `op=complete`. Require the exact case,
row, revision, version and request token. Send the new decimal string in
`value`, the exact rule `unit` and, for paired ranges only, the second
reading in `outer`. An observation requires explicit `value=standard` and
empty units. No client-authored action, outcome or follow-up is accepted.
A failed recheck returns 422 without changing the case. Stale version or
conflicting replay returns 409. An identical retry returns the current state.

The completion journal entry and its event observation store the same receipt.
It includes the server actor, UTC stamp, row, simulated baseline and
`correction` with revision, part, action, reference, before and after readings
and results. The case supplies line, channel and family. Match subsequent
reports, independent review and recurrence by case and row, even after the
current step changes. See [ADR 0058](adr/0058-corrective-action-verification.md).

## Scheduled report rehearsal (WA-034)

GET /api/v1/studio/intake?scenario=complete is a fixed synthetic replay. Allowed
scenarios are complete, missing, recovered, invalid, persistent and sparse.
No uploads, customer identifiers or live modes. A separate SQLite ledger records
accepted windows, fingerprints and attempt outcomes. Four machines share one
report window. An invalid machine blocks that window. The agent can request
review but cannot approve, infer a defect mapping or change an operational case.
All times are UTC. See ADR 0050 for the offline download and mapping contracts.

### WA-024 · Inspection overlay

The existing synthetic equipment archive may contain a UTF-8
`component-map.json` (version 1). Bind one map to one registered view by
key and image SHA-256. Share it only across the listed machine names.
Component labels and explicit aliases are unique after normalization.
An area, shared or provisional entry has a bounded pixel box. An unmarked
entry has no geometry. None authorizes an exact point or a procedure.

GET `/api/v1/studio/equipment-views` returns an optional `componentMap` on
that view only, with machines and components, normalized area coordinates
and no digest, actions or readings. Legacy views remain unchanged.
A malformed map disables the pack. With a map installed, an unlisted
machine or component must not inherit a feature pin in guided checks.
Machine, channel, defect, revision, current row and standards still come
from the scoped case. For paired measurements, the guided UI collects one
value per turn and submits both values together. Corrections use separate
drafts. No changes to the reference or intake write APIs.
