# 0021 · Evidence-backed comparisons and local exports

## Decision

Extend [0020](0020-scoped-assistant.md) with deterministic comparison planning in the synthetic browser. The plan carries a metric, dimension, ordering, optional defect and scoped machine IDs. The dashboard and assistant call the same readers. Explicit comparisons take priority over model classification. Optional browser inference remains limited to read intent. Existing human confirmation, role checks, replay protection and audit paths continue to govern all mutations.

Review signals explain fixed thresholds for adjacent changes, breach runs, dominant tags and coverage. A signal is an observation and cannot authorize a change. Reject ambiguous scope or explain missing data. An incomplete machine cannot win a comparison by defaulting missing observations to zero.

Generate reports locally on demand. Load PDF and ZIP dependencies only when needed. A fixed workbook schema uses typed numbers, escaped inline text and no formulas. There is no upload, new public route, external inference service or credential. The practice catalogue has no command path.

## Consequences

The bounded vocabulary requires regression examples for new questions. Synthetic examples do not validate live report mappings, approved operational procedures or tenant integration. The extended D-B graph applies only to newly seeded synthetic data. Existing stored versions are never rewritten. No schema, configuration or permission change is required. To reproduce the previous experience, use the previous revision and a separate disposable fixture.
