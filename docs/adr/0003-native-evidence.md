# ADR 0003: Separate typed native evidence from legacy synthetic facts

**Status:** Implemented in development; production release gated.

Native reports distinguish good production, whole-machine rejection, partial counts, tag attribution, state intervals and a catalogue that is not a quality-event history. Reusing the synthetic KPI tables would risk changing denominators, misclassifying catalogue creation as a defect event and interpreting state flags as failures.

Use versioned operational tables with atomic imports, pinned source and layout hashes, approved canonical equipment mapping and explicit active heads. Preserve raw evidence in authorized private storage. Native reads and permissions are separate, default to missing/unknown instead of inferred data, and prevent legacy metrics and actions for the same equipment. Unknown measurement units suppress combined rates. Existing legacy synthetic data remains unchanged.

Trade-offs: a second schema, dedicated evidence API and dashboard, and new migration/grant checks. Live Graph polling, event definitions, target evaluation and forecasts require independent approval, testing and supported data. Never include actual client records or identifiers in the public repository or CI.
