# Knowledge Base Map

This page is a visual index. The current diagrams describe what the repository implements. The target diagrams describe the financial model discussed for the next phase.

For detailed evidence, see current-state/README.md.

## Current system overview — VERIFIED

```mermaid
flowchart LR
    User[School staff]
    Frontend[React + Vite frontend]
    API[Express + TypeScript API]
    Mongo[(MongoDB Atlas)]
    Postgres[(PostgreSQL / Neon)]
    Audit[Financial audit events]
    Reports[Reports and receipts]

    User --> Frontend
    Frontend --> API
    API --> Mongo
    API --> Postgres
    Postgres --> Audit
    Postgres --> Reports
    Mongo -. student and class identity .-> Postgres
```

## Current financial model — VERIFIED

~~~mermaid
flowchart TD
    Student[MongoDB Student]
    Class[MongoDB Class]
    Session[PostgreSQL Academic Session]
    Structure[PostgreSQL Fee Structure JSONB]
    Ledger[PostgreSQL Student Fee Ledger]
    Components[Ledger base_components JSONB]
    Adjustments[Ledger Adjustments]
    Payments[Payments]
    Summary[ledger_summary view]
    Reports[Reports and receipts]

    Student --> Ledger
    Class --> Structure
    Class --> Ledger
    Session --> Structure
    Session --> Ledger
    Structure -. copied during upsert .-> Components
    Ledger --> Components
    Ledger --> Adjustments
    Ledger --> Payments
    Components --> Summary
    Adjustments --> Summary
    Payments --> Summary
    Summary --> Reports
~~~

The current implementation does not yet have individual financial charge rows, payment-allocation rows, a supply catalogue, inventory movements, or trip tables. Those are target features.

## Current data ownership — VERIFIED

```mermaid
flowchart TD
    subgraph M[MongoDB owns identity and academic records]
        Users[Users and roles]
        Students[Students]
        Teachers[Teachers]
        Classes[Classes and sections]
    end

    subgraph P[PostgreSQL owns financial records]
        Sessions[Academic sessions]
        Structures[Fee structures]
        Ledgers[Student fee ledgers]
        Payments[Payments]
        Adjustments[Ledger adjustments]
        Expenses[Expenses]
        Audits[Audit events]
    end

    Students -->|student_id text reference| Ledgers
    Classes -->|class_id reference| Structures
    Sessions --> Structures
    Sessions --> Ledgers
    Ledgers --> Adjustments
    Ledgers --> Payments
    Payments --> Audits
    Ledgers --> Audits
```

## Target financial workflow — TARGET

```mermaid
flowchart TD
    Template[Class/year fee structure]
    Student[Student identity and class]
    Account[Student financial account]
    Charge[Individual financial charge]
    Payment[Payment]
    Allocation[Payment allocation]
    Balance[Outstanding balance]
    Carry[Carry-forward link]
    Collection[Late collection]

    Template --> Charge
    Student --> Account
    Account --> Charge
    Payment --> Allocation
    Charge --> Allocation
    Allocation --> Balance
    Balance -->|year closes with balance| Carry
    Carry --> Collection
    Collection --> Payment
```

## Target supplies workflow — TARGET

```mermaid
flowchart TD
    Catalogue[Year-specific supply catalogue]
    ClassFilter[Class filter]
    Order[Student supply order]
    Item[Order line: item, quantity, size, price]
    Charge[Stationery/uniform charge]
    Issue[Inventory issue]
    Return[Return or exchange]
    Credit[Account credit or replacement charge]

    Catalogue --> ClassFilter
    ClassFilter --> Order
    Order --> Item
    Item --> Charge
    Item --> Issue
    Issue --> Return
    Return --> Credit
```

## Where to look by question

| Question | Start with |
|---|---|
| Where is a student stored? | `backend/src/identity/models` |
| How does a fee become a balance today? | current-state/finance-flow.md and backend/src/finance/services/ledger.service.ts |
| What is the proposed future fee model? | financial-target-model.md |
| How are years closed? | `backend/src/finance/routes/academic-years.routes.ts` and `data_flow.md` |
| Which APIs exist? | `api-surface.md` and `backend/src/app.ts` |
| How do MongoDB and PostgreSQL connect? | `mongo-postgres-consistency.md` |
| What is affected by a payment change? | change-impact-matrix.md and current-state/reconciliation-and-defects.md |
