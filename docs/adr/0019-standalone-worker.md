# ADR 0019 — Run each report feed as a one-shot job

WA-037, WA-031 and WA-033. Proposed for engineering review. No tenant data or cloud changes.

A vendor Functions image remains on security hold. The code-only Functions
alternative needs proof of package compatibility and host limits. Test a Linux
Python worker on the Consumption profile to control the OS dependency set,
memory, CPU and timeout. The team owns updates to the image, ODBC and all
packages. Keep the earlier review paths and their evidence independent.

Use the same image for quality every 15 minutes and incremental waste every
hour, with each run handling all four machines. No state polling until its
cadence is approved. Each logical source owns an explicit item set and cursor.
A workbook shared by multiple feeds requires a new single-reader staging
design. Never advance a shared cursor over ignored records. Reconcile changed
manifests before moving checkpoints. Preserve the existing metric definitions,
calculation service, database schema and API.

The candidate is sealed for synthetic testing. No live HTTP listener,
automatic provisioning, role grant, registry push, or publishing workflow.
An isolated SQL Server test exercises durable claims and a separate driver
probe checks the exact container. Neither proves managed identity, network
policy, private SQL throughput or report compatibility on Azure.

Use the [review procedure](../release/worker-review.md) for evidence and
release conditions. Revisit the design after representative batches and a
cost review. Reverting this change removes the candidate without a data
migration or any change to the existing QA target.
