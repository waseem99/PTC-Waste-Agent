# Waste Agent

This repository contains the synthetic development application, report rehearsals and release checks.
The React operator interface uses one conversation for Waste, Quality and Technical guidance.
FastAPI calculates the numbers, checks permissions and records case evidence.
The development profile uses four invented machines and a local SQLite database.

## Start here

- [Run locally](docs/local-development.md) with Python 3.12, Node 22 and the committed frontend lock.
- [Review the consolidated branch](docs/release/consolidation.md) and its validation and reversal steps.
- [Rehearse report intake](docs/handover/report-setup.md) using disposable data before the onsite setup.
- [Check the operator flow](docs/adr/0055-continuous-shift-watch.md) and [guided investigation](docs/adr/0053-unified-investigation.md).
- [Review architecture](docs/architecture.md), [contracts](docs/contracts.md) and [worker boundaries](docs/release/worker-review.md).

## Development boundaries

Keep customer exports, library records, illustrations, identities, tokens and screenshots outside Git and CI.
Local development needs no cloud credentials. The demo persona switch is for rehearsal only.
A synthetic result cannot validate a real source or approve a repair. No automated equipment control or production deployment.

Follow the [engineering rules](AGENTS.md), [roadmap](docs/roadmap.md), [acceptance checks](docs/acceptance.md)
and [issue index](docs/backlog.md). Human review is required before merging. Keep unresolved security findings visible.
