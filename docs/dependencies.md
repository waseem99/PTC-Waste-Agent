# External prerequisites — generic tracker
No actual tenant identifiers, addresses or credentials belong here. Status = unverified until an authorized owner provides evidence.

| Dependency | Owner role | Status | Gate / check |
|---|---|---|---|
| Private repo, review rules | Repository owner | Blocked: public at kickoff | G0: confirm private and protected main |
| Approved Azure dev resources and deployment role | IT | Pending | G2: authorized deployment dry run |
| Data source read permissions and Graph identity | IT | Pending | G2: read-only smoke test |
| Source samples, historical files, mappings, reporting cadence | Data owner | Pending verification | G1/G2: field and grain contract sign-off |
| Waste / quality denominators and failure-state rules | SME | Pending verification | G2/G3: worked examples |
| Approved troubleshooting library | SME | Pending | G2: procedure sign-off |
| Agent maker, environment and consumption capacity | IT | Pending | G2: authenticated sandbox smoke test |
| Entra identity and roles, network and security | IT | Pending | G2/G3: authorization tests |
| UAT owners, release approval and support contacts | Lead/QA | Pending | G3/G4: signed release evidence |

Synthetic implementation may proceed without live access; never infer production approval. Keep supporting evidence in authorized private systems.
