# Current-State Implementation Map

Status: VERIFIED from repository source, SQL definitions, and read-only runtime inspection performed during the audit.

This section is the implementation map. It intentionally does not treat older root-level design documents as proof of current behavior.

## Evidence hierarchy

1. Executable TypeScript in backend/src and frontend/src
2. PostgreSQL schema in backend/sql/001_init.sql
3. MongoDB Mongoose schemas in backend/src/identity/models
4. Route mounting in backend/src/app.ts
5. Frontend route/provider composition in frontend/src/App.tsx
6. Read-only observations from configured databases
7. Existing documentation, only as supporting context

## System boundary

~~~mermaid
flowchart LR
    Browser[Browser / Vite frontend]
    API[Express API :4000]
    Mongo[(MongoDB Atlas)]
    PG[(PostgreSQL / Neon)]

    Browser -->|JWT + JSON over HTTP| API
    API -->|Mongoose| Mongo
    API -->|pg Pool| PG
    API -->|identity enrichment| Mongo
    API -->|financial reads and writes| PG
~~~

## Runtime startup

backend/src/server.ts:

1. Loads dotenv.
2. Imports the Express app.
3. Connects to MongoDB with MONGO_URI.
4. Connects to PostgreSQL with POSTGRES_URI and verifies SELECT 1.
5. Starts HTTP on PORT, defaulting to 4000.
6. Exits if either database connection fails.

backend/src/app.ts requires FRONTEND_URL at import time and configures CORS for that origin. The repository frontend development port is currently 5174, so the backend environment must match it.

## Major subsystems

| Subsystem | Code location | Database | Responsibility |
|---|---|---|---|
| Authentication | backend/src/auth | MongoDB | JWT login, registration, logout blacklist |
| Identity | backend/src/identity | MongoDB | Students, teachers, classes, sections |
| Academic sessions | backend/src/academics and finance routes | PostgreSQL | Current year, closure, promotion |
| Finance | backend/src/finance | PostgreSQL | Fee structures, ledgers, payments, adjustments, expenses |
| Dashboard | backend/src/dashboard | PostgreSQL + MongoDB enrichment | KPIs and recent activity |
| System diagnostics | backend/src/system | PostgreSQL + MongoDB | Reconciliation, replay, timeline, health, activity |
| Frontend shell | frontend/src/App.tsx and components/LayoutShell | N/A | Routing, auth guards, role layouts |
| Frontend state | frontend/src/context | API-backed | Identity, finance, year, logs, auth state |

## Implemented today

- Annual fee structures stored as JSONB component arrays.
- One student_fee_ledgers row per student/session.
- Payments attached directly to a ledger.
- Adjustments attached directly to a ledger.
- Carry-forward table and summary calculation support exist, but the complete creation workflow is not implemented.
- Reports and receipts read PostgreSQL ledger/payment data.
- MongoDB identity records are enriched into finance responses by route-layer lookups.

## Not implemented today

- Student financial accounts spanning all years.
- Individual financial_charges rows.
- payment_allocations rows.
- Stationery catalogue and class-specific student supply orders.
- Uniform sizes, issue, return, exchange, or inventory movements.
- Optional trip events and registrations.
- A complete leaver-with-dues workflow.
- A distributed transaction between MongoDB identity changes and PostgreSQL finance changes.

## Detailed pages

- [Backend map](backend.md)
- [API contracts](api-contracts.md)
- [Data model](data-model.md)
- [Frontend map](frontend.md)
- [Financial flow](finance-flow.md)
- [Reconciliation and defects](reconciliation-and-defects.md)
- [File inventory](file-inventory.md)

## Generated architecture artifacts

These files are regenerated from the backend routes, frontend API references, MongoDB models, and PostgreSQL SQL definitions:

- [API inventory](../generated/api-inventory.md)
- [Frontend API usage](../generated/frontend-api-usage.md)
- [PostgreSQL schema inventory](../generated/postgres-schema.md)
- [MongoDB model inventory](../generated/mongo-models.md)
- [System graph source](../generated/system-graph.mmd)
- [Generation manifest](../generated/manifest.json)

Run `npm run docs:architecture` after source/schema changes. CI runs `npm run docs:architecture:check` and fails if generated artifacts or required current-state pages are stale.
