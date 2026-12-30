# Proposed architecture

[General chat](adr/0045-general-assistant.md) shares the bounded Azure planner with the shift investigation.

[Operator rehearsal](adr/0044-operator-acceptance.md) adds a separately enabled signed synthetic console and foreground report observer. Private development and partial review keep their existing restrictions.

Generic implementation baseline; deployment details must be approved in the target environment. The new [standalone Jobs candidate](adr/0019-standalone-worker.md) is sealed for synthetic review. Managed Python Functions remains an independent review alternative. The custom Functions container remains excluded until its security hold is resolved. See [managed release handoff](release/managed-review-handoff.md).

```mermaid
flowchart TD
    A[Quality observations — 15-minute updates] --> G[SharePoint / Graph adapter]
    B[Partial waste — hourly updates] --> G
    C[Equipment state files] --> G
    G --> F[Python worker — synthetic review only]
    F --> S[(Azure SQL)]
    S <--> API[FastAPI services on Azure App Service]
    UI[React TypeScript UI] <--> API
    CP[Copilot Studio agents] <--> API
    E[Entra ID] --> UI
    E --> API
    K[Key Vault] --> API
    K --> F
    API --> M[Application Insights]
    F --> L[Azure Monitor console logs]
```

- React dashboard, admin and investigation workspace; desktop/tablet responsive.
- Python API owns metric calculation, authorization, case state, approved procedure retrieval and agent tool contracts.
- The worker checks due windows and imports revisions. Backfill requires a separate review.
- Azure SQL stores normalized facts, versioned targets/procedures, cases and audits. No source writeback by default.
- Copilot Studio provides conversational Waste and Technical Agents using scoped backend tools. No additional AI model infrastructure by default.
- Container Registry and App Service host a versioned container. Entra, Key Vault, monitoring and approved network routes protect services.
- Local synthetic mode must run without tenant access. Dev/test and production configuration separated.

Repository layout: frontend/, backend/, functions/, shared/, infra/, copilot/, fixtures/synthetic/, tests/, docs/. Deployment sizing and tenant-specific data contracts belong in approved private documentation.

```mermaid
sequenceDiagram
    participant I as Ingestion
    participant D as Rules and data
    participant C as Case API
    participant A as Agents
    participant O as Operator
    participant Q as Reviewer
    I->>D: Validate and store source version
    D->>C: Evaluate complete-window breach
    C->>C: Create or update case once
    O->>A: Open investigation
    A->>C: Retrieve approved procedure and facts
    A->>O: Ask next permitted question
    O->>A: Record action or observation
    A->>C: Authorized validated write
    I->>D: Ingest post-action results
    Q->>C: Review evidence and close or escalate
```
