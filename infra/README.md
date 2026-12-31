# Azure integration foundation (WA-031/032/033)

These templates describe private review options. The [synthetic checkout](../docs/local-development.md) runs without provisioning. See the [standalone worker review](../docs/release/worker-review.md) for the Container Apps Jobs candidate. Keep the Functions alternative isolated.

main.bicep is a parameterized resource-group template for isolated dev/test/prod resources, user-assigned API and ingestion identities, ACR, SQL Entra-only admin, Blob Storage, Key Vault, App Service, Functions and workspace-based Monitor. Public network access is disabled; app mode and polling are disabled. No code, public routes, customer parameters, SQL users, Graph permissions or secrets are deployed. Network/private endpoints, private DNS, Azure Monitor private link, workload role grants and target-tenant sizing must be reviewed and added in a private environment before deployment. Default SKUs are review placeholders, not approved budget or sizing. Azure Functions host storage/network compatibility must be confirmed in dev; do not relax restrictions automatically.

Offline CI: az bicep build --file infra/main.bicep --outfile /tmp/waste-arm.json. This verifies compilation only. Authorized IT may later run resource-group what-if with private parameters; no automated provisioning workflow exists. Review cost, region, identity, networking, retention, restore, ACR image and separate deployment principals. SQL runtime is still SQLite-only; no Azure SQL migration or live API startup is permitted by current guards. Do not deploy the synthetic container to a live tenant.

Functions bundle: sh infra/package-functions.sh /tmp/waste-function. The root Python dependencies and backend are copied. Mock timer requires a local migrated SQLite database, CONNECTOR_MODE=mock, CONNECTOR_FIXTURE_DIR and INGEST_SCHEDULE. Default disabled. Never set live tenant credentials in repository or CI. Production Functions package and storage binding require IT smoke test.

## Manual gates
1. Make repository private and protect main. Confirm explicit IT authorization and separate resource groups.
2. Review IaC and private network design; run what-if and signed-off dev provisioning. No deployment from PR.
3. Configure Entra app registrations, delegated scope Waste.Access, allowed client IDs, roles and equipment grants in private configuration. App assignments and SSO client are pending.
4. Grant Graph application identity selected site read-only access; allow exact approved SharePoint download host(s). Approve manifest, source format and cadence. No Graph write permission.
5. Implement and validate Azure SQL transaction, migration, concurrency and backup/restore behavior; do not disable SQLite guard.
6. Validate private connectivity, application identity, role grants, telemetry and recovery. Set alerts with approved recipients and action groups; no live alerts configured here.

## Native operational schema
The current reviewed migration head is 0008. Use the schema-specific generated DDL, not the initial script on an existing database. Native evidence requires separate least-privilege grants (API SELECT; ingestion SELECT/INSERT and UPDATE only on native_source_heads), verified by the private deployment checker. Migration/restore is a DBA responsibility. See [native operational integration](../docs/integration/native-operational.md).

The Functions site accepts only the managed Python runtime. Omit the obsolete
custom image path from private parameter files. Review [ADR 0014](../docs/adr/0014-managed-host-isolation.md)
for the two-site publishing controls and remaining checks. Check a compiled file
offline with `python -c 'import json; from release.managed_infrastructure import check_template; check_template(json.load(open("/tmp/waste-arm.json")))' `.
