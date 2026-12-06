# MongoDB and PostgreSQL Consistency

## Ownership rule

The databases must not compete over the same mutable data.

| Domain | Owner | PostgreSQL/MongoDB representation |
|---|---|---|
| Authentication and roles | MongoDB | User documents and role data |
| Student identity | MongoDB | Student document |
| Teacher identity | MongoDB | Teacher document |
| Classes and sections | MongoDB | Class and section documents |
| Academic financial periods | PostgreSQL | `academic_sessions` |
| Fee definitions | PostgreSQL | `fee_structures` |
| Financial account | PostgreSQL | One account per student reference |
| Charges, payments, allocations | PostgreSQL | Transactional financial tables |
| Supplies and inventory | PostgreSQL | Catalogue, orders, and movements |
| Audit and reports | PostgreSQL | Immutable events and read models |

## Cross-database reference

```mermaid
sequenceDiagram
    participant UI as Frontend
    participant API as Backend API
    participant M as MongoDB
    participant P as PostgreSQL

    UI->>API: Create financial record for student_id
    API->>M: Verify student exists and is eligible
    M-->>API: Student identity and current class
    API->>P: Create/update financial account and charge
    P-->>API: Transaction committed
    API-->>UI: Financial result
```

PostgreSQL cannot enforce a foreign key into MongoDB. Therefore every command that creates a financial record must validate the MongoDB reference in the backend. Historical financial rows should also store snapshots such as student name and class when needed for reliable reports.

## Required consistency checks

- Every PostgreSQL financial account references an existing MongoDB student.
- Every charge has a valid student reference and academic session.
- Every payment belongs to the correct student account.
- Payment allocation totals do not exceed the payment amount.
- Charge balance equals charge amount minus valid allocations and adjustments.
- A supply issue has a matching supply order item.
- A return creates an inventory movement and a financial credit or replacement charge.
- A student with financial history is archived, not hard-deleted.
- Class changes affect future charges, not historical charge snapshots.

## Reconciliation endpoint/job

The existing system already has reconciliation routes under `backend/src/system/routes`. These should evolve into an administrative report that checks both directions:

```text
MongoDB students → PostgreSQL accounts
PostgreSQL accounts → MongoDB students
MongoDB class assignments → current enrollment snapshots
Payments → allocations
Supply issues → inventory movements
Charges → calculated balances
```

The first version should be read-only. Repairs should be explicit, audited commands rather than automatic destructive fixes.
