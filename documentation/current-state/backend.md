# Current Backend Map

Status: VERIFIED from backend/src.

## Composition root

backend/src/app.ts mounts these route groups:

| Mount point | Router source | Outer role gate |
|---|---|---|
| /api/auth | auth/routes/auth.routes.ts | Public mount; route-specific |
| /api/system | reconciliation, consistency, replay, timeline | ADMIN |
| /api/students | identity/routes/students.routes.ts | ADMIN or TEACHER |
| /api/classes | identity/routes/classes.routes.ts | ADMIN or TEACHER |
| /api/sections | identity/routes/sections.routes.ts | ADMIN or TEACHER |
| /api/teachers | identity/routes/teachers.routes.ts | ADMIN or TEACHER |
| /api/academic-year-system | academics/routes/academicYear.routes.ts | ADMIN or TEACHER |
| /api/academic-years | finance/routes/academic-years.routes.ts | ADMIN or TEACHER |
| /api/ledgers | finance/routes/ledgers.routes.ts | ADMIN or TEACHER |
| /api/expenses | finance/routes/expenses.routes.ts | ADMIN or TEACHER |
| /api/students/:studentId/receipts | finance/routes/receipts.routes.ts | ADMIN or TEACHER |
| /api/reports | finance/routes/reports.routes.ts | ADMIN or TEACHER |
| /api/receipts | finance/routes/receipt-detail.routes.ts | ADMIN or TEACHER |
| /api/system/activity | system/routes/activity.routes.ts | ADMIN |
| /api/fee-structures | finance/routes/feeStructure.routes.ts | ADMIN or TEACHER |
| /api/dashboard | dashboard/routes/dashboard.routes.ts | ADMIN |
| /api/dashboard/bootstrap | dashboard/routes/bootstrap.routes.ts | ADMIN |
| /health | system/routes/health.routes.ts | Public |

The route-level middleware is the effective policy. Some routers repeat requireAuth or requireRole; the app mount also supplies authentication and role gates.

## Authentication

### MongoDB user model

identity/models/User.model.ts stores:

- name
- lowercased unique email
- bcrypt passwordHash
- role: ADMIN or TEACHER
- status: ACTIVE or INACTIVE
- Mongoose timestamps

### Token flow

1. POST /api/auth/login checks an active user and bcrypt password.
2. A JWT is issued for 24 hours with userId, role, and a generated jti.
3. The frontend stores it in localStorage under ska_token.
4. requireAuth verifies the token and rejects blacklisted JTIs.
5. POST /api/auth/logout adds the JTI to an in-memory blacklist until expiry.
6. GET /api/auth/me returns the authenticated user identity.

The blacklist is process-local and is lost on server restart. There is no refresh-token flow.

### Auth routes

| Method | Path | Access | Behavior |
|---|---|---|---|
| POST | /api/auth/register | Public only for first user; otherwise ADMIN | Validates and creates user |
| POST | /api/auth/login | Public, rate-limited | Returns JWT and user info |
| GET | /api/auth/me | Authenticated | Returns current JWT user |
| POST | /api/auth/logout | Authenticated | Blacklists current JTI |

## Identity subsystem

### Student routes

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | /api/students?page=&limit=&status= | ADMIN/TEACHER | Paginated list with optional status |
| GET | /api/students/:id | ADMIN/TEACHER | Single student |
| POST | /api/students | ADMIN | Admission with required identity fields |
| PATCH | /api/students/:id/status | ADMIN | Validated status update |
| PATCH | /api/students/:id/assignment | ADMIN | Sets classID and sectionID |
| PATCH | /api/students/:id | ADMIN | Whitelisted profile update |

Admission does not create a financial record. Finance creation is triggered separately by frontend fee-structure logic.

### Class routes

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | /api/classes | ADMIN/TEACHER | Lists classes |
| POST | /api/classes | ADMIN | Creates a unique ClassName |

### Section routes

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | /api/sections?classID= | ADMIN/TEACHER | Lists sections, optionally filtered |
| POST | /api/sections | ADMIN | Creates a section |
| PATCH | /api/sections/:id/teacher | ADMIN | Assigns class teacher |

### Teacher routes

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | /api/teachers | ADMIN/TEACHER | Lists teachers |
| GET | /api/teachers/:id | ADMIN/TEACHER | Gets one teacher |
| POST | /api/teachers | ADMIN | Creates teacher |
| PATCH | /api/teachers/:id/status | ADMIN | Sets Active or Inactive |

## Academic session routes

There are two overlapping route modules.

### /api/academic-year-system

Implemented in academics/routes/academicYear.routes.ts.

| Method | Path | Behavior |
|---|---|---|
| GET | /state | Splits sessions into current, next, and past using server date |
| GET | /current | Returns latest open session by start date |
| POST | /create-next | Creates an open session one year after latest |

The mount allows any authenticated role. create-next only requires authentication, not ADMIN.

### /api/academic-years

Implemented in finance/routes/academic-years.routes.ts.

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | / | ADMIN/TEACHER | Lists sessions through mapAcademicSession |
| POST | / | ADMIN | Creates named session |
| POST | /:id/close | ADMIN | Sets is_closed and closed_at |
| GET | /:id/pending-summary | ADMIN/TEACHER | Counts ledgers with positive current pending |
| GET | /:id/promotion-readiness | ADMIN/TEACHER | Checks next session and fee structures |
| POST | /:id/run-promotion | ADMIN | Promotes students and creates next-year ledgers |

Promotion uses a hard-coded class order from Playgroup through Class 12. It mutates Mongo students, creates PostgreSQL ledgers, and finally sets is_promotion_locked=true. There is no distributed transaction across the two databases.

## Finance subsystem

### Fee structures

feeStructure.service.ts stores components as a JSONB array.

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | /api/fee-structures?sessionId= | Authenticated | Lists structures |
| POST | /api/fee-structures | ADMIN | Creates empty DRAFT |
| POST | /api/fee-structures/:id/components | ADMIN | Appends component object |
| DELETE | /api/fee-structures/:id/components/:componentId | ADMIN | Removes DRAFT component |
| POST | /api/fee-structures/:id/activate | ADMIN | Activates non-empty structure |
| DELETE | /api/fee-structures/:id | ADMIN | Deletes DRAFT |
| POST | /api/fee-structures/clone | ADMIN | Clones structures to another session |

The database has a partial unique index allowing only one ACTIVE structure per class/session. The service does not explicitly verify that a session is open during activation.

### Ledgers

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | /api/ledgers?year=session UUID | ADMIN/TEACHER | Lists summaries for session |
| GET | /api/ledgers?studentId=Mongo ID&year=session UUID | ADMIN/TEACHER | Returns one summary in an array |
| GET | /api/ledgers/:ledgerId/summary | ADMIN/TEACHER | Summary plus carry-forward helper |
| GET | /api/ledgers/:ledgerId | ADMIN/TEACHER | Full ledger with adjustments/payments |
| GET | /api/ledgers/:ledgerId/payments | ADMIN/TEACHER | Payment list |
| GET | /api/ledgers/:ledgerId/adjustments | ADMIN/TEACHER | Adjustment list |
| POST | /api/ledgers | ADMIN | Creates ledger for open session |
| POST | /api/ledgers/:ledgerId/payments | ADMIN | Adds payment transactionally |
| POST | /api/ledgers/:ledgerId/adjustments | ADMIN | Adds adjustment transactionally |
| PATCH | /api/ledgers/:ledgerId | ADMIN | Updates base components if unpaid |

### Expenses

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | /api/expenses?category=&from=&to=&limit=&offset= | ADMIN/TEACHER | Filtered and paginated expenses |
| POST | /api/expenses | ADMIN | Validates, inserts, and audits expense |

Expenses have no academic_session_id in the repository schema.

### Reports and receipts

| Method | Path | Behavior |
|---|---|---|
| GET | /api/reports/collection-summary?year= | Fee, collected, pending, adjustment totals |
| GET | /api/reports/class-wise-dues?year= | Pending grouped by Mongo class ID |
| GET | /api/reports/payment-history?year=&fromDate=&toDate= | Payment history |
| GET | /api/reports/income?year=&fromDate=&toDate= | Income, enriched with student names |
| GET | /api/reports/expenses?year=&fromDate=&toDate= | Date-scoped expenses |
| GET | /api/reports/combined?year=&fromDate=&toDate= | Income and expenses |
| GET | /api/reports/year-end?year= | Materialized monthly summary |
| GET | /api/reports/pending-fees?year=session UUID | Outstanding ledger rows |
| GET | /api/students/:studentId/receipts | Student payment history |
| GET | /api/receipts/:paymentId | Printable receipt |

## Dashboard

/api/dashboard is ADMIN-only. It reads PostgreSQL financial data and calls Mongo identity lookup functions to resolve names.

| Method | Path | Behavior |
|---|---|---|
| GET | /api/dashboard?year= | Overview, class collections, ten recent payments |
| GET | /api/dashboard/overview?year= | High-level totals |
| GET | /api/dashboard/monthly-collections?year= | Monthly collections |
| GET | /api/dashboard/class-collections?year= | Collections by class |
| GET | /api/dashboard/finance-summary?year= | Income, expenses, balance |
| GET | /api/dashboard/bootstrap?year=session UUID | Overview, ledgers, fee structures, expenses |

The bootstrap service queries expenses by academic_session_id, but the repository expenses table has no such column.

## System diagnostics

| Method | Path | Behavior |
|---|---|---|
| GET | /api/system/reconciliation | Compares ledger student IDs to Mongo students |
| GET | /api/system/finance-consistency-check | Checks mathematical ledger integrity |
| GET | /api/system/ledger-replay/:ledgerId | Recomputes a ledger using Decimal.js |
| GET | /api/system/ledger-timeline/:ledgerId | Builds chronological timeline |
| GET | /api/system/activity?limit=&offset= | Reads and enriches audit events |
| GET | /health | Checks PostgreSQL and MongoDB |

## Error and transaction conventions

- ValidationError maps to HTTP 400.
- NotFoundError maps to HTTP 404.
- ConflictError maps to HTTP 409.
- UnprocessableError maps to HTTP 422.
- Unexpected errors map to HTTP 500.
- PostgreSQL mutations generally use withTransaction or explicit client transactions.
- Audit logging occurs after the main transaction and catches its own failures, so an audit failure does not roll back the financial change.
