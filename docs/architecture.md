# Application architecture

## Current development profile

The four-machine synthetic application serves a React and TypeScript UI from FastAPI. It uses local SQLite,
invented reports and optional read-only equipment illustrations. The reference service keeps its own case ledger.
No source file, private library or artwork is bundled into the public application.

- [Conversation and specialist handover](adr/0054-operator-command-center.md) share a [visible-tab watch](adr/0055-continuous-shift-watch.md). A timer can open a check. It cannot create or approve a case.
- [Azure planning](adr/0043-azure-responses.md) and [general questions](adr/0045-general-assistant.md) use bounded tool choices when enabled. Local rules handle calculations, scope and fallback.
- [Report rehearsal](adr/0050-scheduled-report-rehearsal.md) and [source contracts](contracts.md) separate validation from activation. See [local setup](local-development.md) for profiles.
- The [standalone worker](adr/0019-standalone-worker.md) is a sealed review candidate. Managed Functions remains a separate option. The custom Functions image stays on security hold.

## Proposed private integration

The diagram describes design options. Each needs independent authorization, source validation and infrastructure review.
The synthetic application does not require this topology.

```mermaid
flowchart TD
    A[Quality observations — 15-minute updates] --> G[SharePoint / Graph adapter]
    B[Partial waste — hourly updates] --> G
    C[Equipment state files] --> G
    G --> F[Python worker — synthetic review only]
    F --> S[(Azure SQL)]
    S <--> API[FastAPI services on Azure App Service]
    UI[React TypeScript UI] <--> API
    CP[Optional Copilot Studio connector] <--> API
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
- Optional Copilot Studio clients use scoped tools. Confirm channel use before retiring the connector.
- Container Registry and App Service host a versioned container. Entra, Key Vault, monitoring and approved network routes protect services.
- Local synthetic mode must run without tenant access. Dev/test and production configuration separated.

Repository layout: frontend/, backend/, worker/, functions/, infra/, copilot/, fixtures/synthetic/, tests/, docs/. Deployment sizing and tenant-specific data contracts belong in approved private documentation.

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
