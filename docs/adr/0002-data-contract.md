# ADR 0002 — canonical foundation schema
Status: proposed; business validation outstanding.
- Source versions uniquely identify kind, external key and revision; retain run and SHA-256. Run records hold status and parser version. Raw malformed examples are fixtures, not accepted facts.
- Equipment and defects use synthetic codes; source mappings and schedules are effective-dated. Observations reference source and equipment; waste reports store production and waste once, tags reference report; machine intervals hold state and UTC bounds.
- Targets and procedures versioned by equipment/defect; snapshots reference source and metric definition; case references target and procedure versions, stable breach key and optimistic row version. Evidence, responses, actions, reviews and audit are append-oriented.
- SQLite check constraints and FK enforcement are exercised locally; Azure SQL migration and concurrency remain later tests. No real KPI definitions, authorization or state-transition implementation in G0.
