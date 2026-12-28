# 0039 · Unscripted shifts and reproducible agent evaluation

Proposed for WA-024, WA-026 and WA-027. Internal synthetic practice only.

## Decision

Keep the guided scenarios and continuous day available. Add an eight-hour exercise starting at 10:00 UTC where the next report arrives on a decision. Store the seed and decision prefix in component state. Rebuild the facts on a read and check each response at its original cutoff. A replay can reproduce a finding on the same code and dependency versions without writing to the database.

Each line has an incident with a variable start, duration, defect, severity and response. Two incidents overlap. One quality export arrives an hour late. An inspection challenges the waste leader at the overlap. Additional conflicting samples and a one-in-twenty chance of a shared label error during an incident keep agreement distinct from ground truth. High excess waste can generate a five-minute stop. These are exercise parameters.

One decision per hour can target a line and defect supported by both a current match and an eligible investigation route. The synthetic cost is four units of production next hour. During an incident a matching response can remove 0, 40, 60 or 80 percent of excess waste in each of the next two hours. Responses do not stack. New random draws depend on seed, line and hour, so the no-response comparison preserves the same underlying events. Fleet percentages divide total waste by total production. Quality remains separate.

## Evidence and comparison

- The offline driver selects a simulated report, checks the returned ticket, polls up to three times per request and uses the bounded retrieval retry policy. Parse deterministic XLSX waste and JSON quality and state exports through the existing adapters. Check file integrity, line coverage, counts and state continuity. Rebuild the delayed window at the next hour while keeping its original delayed flag. An earlier choice cannot rely on later evidence.
- Use the regular team calculation, priority and inquiry code on only the frames available at the cutoff. The exercise uses the synthetic manager view and default library. No historical action credit, saved conversations, external model, tenant access or real procedure execution.
- Evaluate 256 fixed, observation-only shifts using normalized frames for speed. Compare with the export path at 24 cutoffs in tests. Independently compute bands, holds and priority ties from raw counts with rational arithmetic. Check route availability and suppression separately. These checks overlap. Do not add them to form a single accuracy score.
- Score the first proposed tag only during a generated fault and disclose coverage. Compare hour 3–7 projections against final waste and a flat estimate. Count critical misses and false alarms at 5%. The final report and hidden fault are available to the scorer only. Forecast observations share shifts, so they are correlated. No claims about operational accuracy, causal diagnosis or measured savings.
- The fixed suite is a regression set. Keep the original inputs, denominators and comparison visible when changing the policy. Investigate deteriorations before changing the test baseline. Use separate data for any future tuning and validation.

## Boundaries and reversal

Both reads are limited to the synthetic SQLite dashboard. The benchmark is fixed size with a per-process lock and one cached result. First load includes the complete run. Export caching is bounded to 128 synthetic windows. No arbitrary download targets, live browser sessions, credentials or uploads. No schema change, timer or deployment. Revert the paired UI and API changes together. Restarting clears process caches. Closing the exercise discards the run and leaves the QA data intact.
