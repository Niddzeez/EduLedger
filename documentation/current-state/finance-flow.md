# Current Financial Flow

Status: VERIFIED from the ledger service, routes, SQL views, mappers, contexts, and finance pages.

## Current ledger lifecycle

~~~mermaid
sequenceDiagram
    participant UI as StudentDetails / promotion UI
    participant API as /api/ledgers
    participant PG as PostgreSQL
    participant Audit as financial_audits

    UI->>API: Find ledger for student + session
    API->>PG: Read ledger summary
    alt no ledger
        UI->>API: POST ledger with fee snapshot
        API->>PG: Validate open session and insert ledger
        API->>Audit: LEDGER_CREATED after commit
    else ledger exists
        UI->>API: Read summary
        opt no payment exists
            UI->>API: PATCH base components
            API->>PG: Update JSONB snapshot
        end
    end
~~~

StudentDetails automatically calls upsertLedgerFromFeeStructure when the student is active, has a class, and the selected session has an ACTIVE fee structure. Viewing a student can therefore create a ledger as a side effect.

## Current formula

For an annual ledger:

~~~text
base_total        = sum(base_components[].amount)
adjustments_total = sum(ledger_adjustments.amount)
current_total     = base_total + adjustments_total
paid_total        = sum(payments.amount)
pending           = current_total - paid_total
~~~

The extended summary also reads carry-forward entries for the student/session and calculates:

~~~text
total_due = current_total + carry_forward_total
remaining = total_due - paid_total
~~~

The SQL ledger_summary view itself does not include carry-forward. Carry-forward is added in the TypeScript service response.

## Payment flow

POST /api/ledgers/:ledgerId/payments:

1. Validates UUID, positive amount, payment mode, and collector.
2. Opens a PostgreSQL transaction.
3. Locks the ledger row with SELECT FOR UPDATE.
4. Reads the ledger summary.
5. Reads the ledger academic session.
6. Reads carry-forward total.
7. Rejects an amount above the calculated remaining balance.
8. Inserts the payment with the ledger student ID.
9. Commits the transaction.
10. Writes PAYMENT_RECORDED after commit.

Payments are allowed on closed academic sessions in the backend.

There is no allocation by fee component. The payment is attached to the ledger as a whole.

## Adjustment flow

POST /api/ledgers/:ledgerId/adjustments:

1. Validates type and sign.
2. Requires reason and approver.
3. Locks the ledger in a PostgreSQL transaction.
4. Rejects adjustments for closed academic sessions.
5. Inserts the signed adjustment.
6. Audits ADJUSTMENT_ADDED after commit.

Adjustments are append-only; there is no update or delete endpoint.

## Base-component update flow

PATCH /api/ledgers/:ledgerId:

- Validates non-empty positive components.
- Service locks the ledger.
- Rejects updates if any payment exists.
- Database trigger independently rejects changes after payment.
- Audits LEDGER_BASE_COMPONENTS_UPDATED after commit.

The service does not explicitly reject updates to a closed session when no payment exists. The database trigger also does not check session closure.

## Receipt flow

GET /api/receipts/:paymentId:

1. Reads payment joined to ledger_summary.
2. Calculates a row-number sequence within the academic year ordered by payment creation time and ID.
3. Resolves student and class names from MongoDB.
4. Returns receipt number SKA-{startYear}-{sequence}.

The frontend compatibility helper getReceiptNumber generates REC-{first eight payment ID characters}, while the server generates the SKA number. These are inconsistent representations.

## Academic-year closure and promotion

The Settings page asks for pending balances, optionally runs promotion, and then calls the close endpoint.

Promotion:

1. Checks the session exists, is not closed, and promotion is not locked.
2. Finds the next session by later start_date.
3. Reads class IDs from MongoDB.
4. Applies a hard-coded order: Playgroup, Nursery, LKG, UKG, 1–12.
5. Validates next-year ACTIVE fee structures.
6. Reads active Mongo students with a class.
7. Bulk updates Mongo class IDs; Class 10 becomes Alumni with no class/section.
8. Creates next-year PostgreSQL ledgers for promoted students.
9. Sets is_promotion_locked=true.

The student mutations and financial mutations are not one distributed transaction. A failure after Mongo updates but before all ledgers or the lock update can leave partial state.

The normalized finance close workflow now runs inside the close endpoint's PostgreSQL transaction. It reads unpaid normalized charges for the session, creates one idempotent `financial_carry_forwards` row per active student's unpaid charge for the next session, marks non-Active students with unpaid normalized charges as `LEFT_WITH_DUE`, and then closes the session. The older JSONB ledger workflow remains separate until the frontend is migrated.

## Reports

### Direct report path

Income, expense, combined, pending, collection summary, class-wise dues, and payment history query base PostgreSQL tables/views on demand.

### Materialized-view path

getYearEndStatementFast reads finance_monthly_summary. Because the view is materialized, it can become stale after payments or expenses change. No refresh call is present in the backend.

### Date semantics

- Income uses payment created_at.
- Expenses use expense_date.
- Income is scoped by ledger academic year.
- Expenses are scoped by whether expense_date lies inside the session date window.
- Combined report subtracts collected cash from expenses; it is not an accrual statement.

## Current business limitations

- One ledger is a JSON snapshot, not individual charge rows.
- Payments do not identify which fee component they settled.
- No explicit payment priority exists.
- Carry-forward is not a complete year-close operation.
- No supply or uniform transaction model exists.
- No optional trip model exists.
- Pending-fee reports do not include carry-forward totals.
