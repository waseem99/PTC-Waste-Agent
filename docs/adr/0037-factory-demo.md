# 0037 · Isolate the continuous factory rehearsal

Proposed for synthetic engineering review under WA-024, WA-026 and WA-027.

## Decision

Use a browser clock and a bounded read endpoint in the synthetic SQLite dashboard. The presenter chooses one of four stories. Each application process builds each story lazily under its own lock. It reflects table definitions from the migrated workspace and creates separate in-memory tables with foreign keys. No business rows, case identities or configuration are copied. A viewer can request any frame, including a later decision, because the endpoint only projects a predefined training story. It grants no operational authority. Repeated reads share the same snapshot within that process. Source and case IDs can change on process restart.

Each arrival feeds the incremental workbook and JSON adapters, hourly target evaluation, shift analysis, quality and technical specialists, and command summary. Two extra frames in guided stories replay versioned commands with separate simulated principals. The sample, response and reviewer evidence are scripted. The presenter can play all roles. This cannot demonstrate real separation of duties, infer causality or approve an operational action.

## Limits

- Use invented eight-hour shifts from 10:00 UTC, with 4% warning and 5% critical shift bands. An hourly waste rate above 5% triggers a case. The shift percentage uses total waste divided by total production. Quality sample counts are independent. A six-minute failure on selected lines exercises state coverage.
- Keep 54 frames at most per process. Dispose each training database after the final frame. On error discard the incomplete timeline and regenerate on retry. First reads can take longer than the selected playback interval. The browser schedules the next tick only after a valid response.
- Continuous monitoring repeats the same 24 synthetic hours. It runs while the presentation is visible and active. No wall-clock ingestion service, external inference, machine control, live data or credentials.
- No migrations or deployment changes. Closing the view drops the cursor. Reverting to the preceding paired build removes the route and UI. QA work is independent of the rehearsal.

See the [walkthrough and acceptance checks](../uat/factory-demo.md).
