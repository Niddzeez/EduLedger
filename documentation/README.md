# Smart Kids Academy Knowledge Base

This directory is the repository's architecture and domain knowledge base. It explains the implemented frontend, backend, MongoDB, PostgreSQL, and the school's financial rules.

The documentation is deliberately split:

- current-state/ describes behavior verified from executable code and database definitions.
- Root-level documents describe design intent, historical decisions, or cross-cutting concepts.
- financial-target-model.md describes the proposed future financial model; it is not a description of tables that currently exist.

## Start here

- [Verified current-state map](current-state/README.md) — implementation-based inventory
- [Knowledge base map](knowledge-base.md) — current versus target visual diagrams
- [Current backend map](current-state/backend.md) — modules, services, routes, and authorization
- [Current data model](current-state/data-model.md) — MongoDB, PostgreSQL, and cross-database references
- [Current frontend map](current-state/frontend.md) — providers, pages, routes, and API consumers
- [Current financial flow](current-state/finance-flow.md) — actual ledger, payment, reporting, and year workflows
- [Current defects and gaps](current-state/reconciliation-and-defects.md) — verified inconsistencies and missing features
- [Target financial model](financial-target-model.md) — proposed charges, supplies, inventory, and trip design

## Existing design and historical documents

These are useful context, but some describe earlier implementation phases or intended architecture. Use current-state/ for claims about what runs today.

- [System architecture](system_architecture.md)
- [Data flow](data_flow.md)
- [Domain models](domain-models.md)
- [Backend API derivation](backend-API-derivation.md)
- [Frontend architecture](frontend-architecture.md)
- [Error handling and invariants](error-handling-and-invariants.md)
- [Architecture decisions](architecture_decisions.md)
- [Database migration and seeding plan](database-migration-and-seeding-plan.md)

## Confidence labels

Current-state pages use these labels:

- VERIFIED — directly supported by executable code or the repository SQL definition.
- OBSERVED — read-only observation from a running database or server.
- INFERRED — behavior inferred from multiple files and needing a focused test.
- GAP — required behavior that does not currently exist.
- TARGET — proposed future behavior, not implemented.

## Documentation rule

Database migrations, application schemas, and executable code remain the source of truth. This knowledge base explains those sources and records business rules that cannot be inferred reliably from code alone.

When a change affects a domain, update the relevant current-state page in the same change. If the change is not implemented yet, place it under target design and label it TARGET.

## Keeping the map current

The generated inventories are rebuilt with `npm run docs:architecture`. Run `npm run docs:architecture:check` to verify that the checked-in artifacts match the current source. The same check runs in `.github/workflows/architecture.yml` on relevant pull requests and pushes.
