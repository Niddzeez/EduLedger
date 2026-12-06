# Current Reconciliation, Gaps, and Defects

Status: VERIFIED from code/schema inspection, with OBSERVED items marked separately.

## High-priority gaps

### Supplies and trips do not exist yet — GAP

No current Mongo model, PostgreSQL table, route, service, context, page, or report exists for:

- yearly supply catalogue;
- class-specific stationery options;
- student supply orders;
- upfront, credit, or partial supply settlement;
- uniform sizes and quantities;
- inventory issue;
- returns or exchanges;
- optional trips and registrations.

The proposed model in financial-target-model.md is future design only.

### Individual financial charges do not exist — GAP

The current model has one annual ledger with JSONB base components. It cannot natively answer:

- which exact fee item a payment settled;
- which stationery item remains unpaid;
- which uniform was returned;
- whether a trip charge is optional;
- a permanent student account statement spanning years.

### Carry-forward creation is incomplete — GAP

The repository has carry_forward_entries and service-side read calculations, but:

- year closing only sets is_closed;
- no close workflow creates entries;
- no endpoint creates or reviews them;
- no migration of unpaid component rows exists;
- pending-fee reports calculate only current ledger totals.

### No cross-database transaction — RISK

Promotion updates Mongo students and then creates PostgreSQL ledgers. A failure between those operations can leave inconsistent state. Reconciliation is read-only and does not repair partial promotion.

### Audit logging is not atomic with mutation — RISK

Financial changes commit first. logFinancialEvent runs afterward and swallows audit insertion errors. A successful payment can therefore exist without an audit event.

## Verified code inconsistencies

### Academic-year shape mismatch

academic-years.routes.ts maps rows to id, year, startDate, endDate, status. The initial AcademicYearContext load maps that to name and isClosed. After closing, closeYear reloads raw results without applying the same mapping. The context can therefore hold two incompatible shapes.

### Closed-year payment contradiction

- Backend addPayment explicitly allows payments on closed years.
- StudentDetails marks closed years read-only and disables the payment button.
- The UI displays a late-settlement warning but cannot submit the payment.

### Receipt-number mismatch

- Server receipt endpoint: SKA-{startYear}-{sequence}.
- Frontend compatibility helper: REC-{payment ID prefix}.
- Thermal receipt uses the frontend helper.

### Dashboard bootstrap references a missing expense column

dashboard/services/bootstrap.service.ts queries expenses WHERE academic_session_id = $1, but expenses in 001_init.sql has no such column. This endpoint is inconsistent with the repository schema.

### Fee-structure validation route bug

In feeStructure.routes.ts, missing fields construct a ValidationError and then return without sending or throwing it in the create and add-component handlers. Such requests can leave the HTTP request unresolved.

### Academic-session multiplicity

The repository SQL attempts to enforce a single open session with a partial unique index. The application has two session-creation routes and does not consistently validate overlaps. A live snapshot previously showed multiple open sessions and duplicate periods, so this invariant needs data cleanup and runtime testing.

### Materialized report staleness

finance_monthly_summary is defined WITH NO DATA, and the application contains no refresh call. Year-end reports can therefore be empty or stale even when base payments and expenses have changed.

### Expense scope inconsistency

- The table has no session FK.
- Dashboard overview aggregates expenses globally.
- Direct expense reports infer session by date range.
- Bootstrap expects a session FK.

These paths can disagree about an expense's academic year.

### Class-promotion inconsistency

- Backend uses a fixed semantic order including Playgroup/Nursery/LKG/UKG and 1–12.
- StudentDetails has a separate numeric sort path for single-student promotion.
- Bulk promotion is implemented in the backend and settings page, while BulkPromotion.tsx calls /api/academic-years/:id/lock-promotion, which is not mounted in app.ts.

### Identity validation is incomplete

Financial routes validate the shape of Mongo ObjectIds, but ledger creation does not verify that the student or class actually exists in MongoDB before writing PostgreSQL rows. Reconciliation detects orphan ledger student IDs only after the fact.

### Frontend report duplication

Server-backed report components and older local aggregation components coexist. They do not necessarily use the same academic-year normalization, date semantics, or expense scope.

### Frontend build health

The repository has known frontend TypeScript/build problems from stale context properties and a PrintUtils.tsx/printUtils.ts casing conflict. Both frontend and backend should be revalidated after mapping changes.

## Database versus live-database observations

The following were observed earlier through read-only PostgreSQL queries and are a dated environment snapshot:

- Duplicate academic-period labels/periods existed, including 2025-26 and 2025-2026.
- Multiple sessions were open at the same time.
- carry_forward_entries contained no rows.
- Base payment/expense totals did not match materialized monthly summary totals, confirming staleness.
- No negative balances or overpaid ledgers were found in the sampled consistency checks.

Rerun these queries before migration and save the result as a dated reconciliation report.

## Recommended repair order

1. Make current API and data contracts consistent.
2. Fix academic-session naming, overlap, and open-session enforcement.
3. Fix report materialization or remove the materialized-view dependency.
4. Complete cross-database identity validation and reconciliation.
5. Implement charge/allocation migration in a new versioned schema.
6. Add supplies, inventory, returns, and trips.
7. Add automated tests for late payment and year closing.
