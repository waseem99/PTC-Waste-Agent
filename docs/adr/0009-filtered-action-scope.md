# ADR 0009 — Explicit action eligibility and configurable review scope

**Status:** Proposed, offline review only.

## Decision

- Keep the complete defect catalogue as a reference, separate from action eligibility. Derive eligibility from an explicit saved table category value filter, independently reconcile the matching row set with visible rows, and retain source checksum and row lineage. Missing, stale, unsupported or empty filters fail closed.
- A mapping candidate may reference only eligible codes and a known observed machine/tag pair; mixed or duplicate codes are rejected. Exact tag matches do not establish code mappings, eligibility, approval or procedures. Sample actions remain inactive; unclassified observed tags are not an action backlog.
- The demo profile enforces four configured assets. An explicitly isolated scale-review profile supports a bounded configured set of up to 64 assets, with the same deterministic calculations. Candidate expansion names are metadata only, never equipment grants, mappings or live configuration.
- No changes to production data, agent actions, authorization, database schema or calculation definitions. The review connector still exposes read-only evidence, excluding samples, mapping candidates and unapproved MTBF.

## Evidence and rollback

Regression coverage: selected/excluded codes, stale and unsupported filters, mixed-code rejection, v2 private profile, four- and eight-asset synthetic imports and replay, same metric formula and scope restriction. The dashboard distinguishes catalogue, eligibility, samples and unclassified tags. Private profile and sidecar are checksum-bound; legacy v1 remains readable with zero eligible codes.
Rollback is code/profile-only: return to the prior reviewed revision and matching v1 profile and sidecar. No migrations, writes to existing review data, deployment or automatic activation. Before production activation require confirmed full equipment mappings, source cadence/count mode, UPDT boundaries, code crosswalk, approved SOPs and IT/SME approval.
