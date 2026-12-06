# Current API Contracts

Status: VERIFIED from route handlers, validators, and mappers. This is a behavior map, not a generated OpenAPI file.

## Common behavior

- JSON request and response bodies.
- Authorization header: Bearer JWT.
- 401 removes the frontend token and redirects to /login.
- App errors are returned as { error: string }.
- Every mounted API route except auth bootstrap/login and health requires authentication.
- Role checks are ADMIN or ADMIN/TEACHER as described in backend.md.

## Authentication commands

### POST /api/auth/register

Request:

~~~json
{
  "name": "Admin",
  "email": "admin@example.com",
  "password": "minimum 12 characters with number and special character",
  "role": "ADMIN"
}
~~~

The first user can register without a token. Later registrations require ADMIN.

### POST /api/auth/login

Request:

~~~json
{
  "email": "admin@example.com",
  "password": "..."
}
~~~

Response:

~~~json
{
  "token": "JWT",
  "userId": "Mongo ObjectId",
  "name": "Admin",
  "role": "ADMIN"
}
~~~

### GET /api/auth/me

Response contains userId, name, and role from the JWT/current user lookup.

## Identity commands

### POST /api/students

Required request fields:

~~~text
firstName
lastName
gender
dateOfBirth
phoneNumber
nationality
~~~

Additional Student schema fields are accepted by Mongoose. Response is mapped to a frontend Student shape with id instead of _id.

### PATCH /api/students/:id/status

Request:

~~~json
{ "status": "Active" }
~~~

Allowed status values:

~~~text
Active, Inactive, Alumni, Transferred, Withdrawn, Expelled
~~~

### PATCH /api/students/:id/assignment

Request:

~~~json
{
  "classID": "Mongo class ObjectId",
  "sectionID": "Mongo section ObjectId"
}
~~~

The route validates presence but does not verify that the class and section exist or that the section belongs to that class.

### PATCH /api/students/:id

Profile-only update. The whitelist includes names, contact fields, parent/address/academic documents, demographic fields, sibling count, and picture URL. Status, classID, and sectionID are rejected on this generic route and must use command routes.

### POST /api/classes

Request:

~~~json
{ "ClassName": "5" }
~~~

The Mongo unique index produces a conflict for duplicate class names.

### POST /api/sections

Request:

~~~json
{
  "classID": "Mongo class ObjectId",
  "name": "A",
  "classTeacherID": "optional Mongo teacher ObjectId"
}
~~~

The Mongo compound unique index prevents duplicate section names within one class.

### POST /api/teachers

The route requires the Mongoose Teacher fields, including firstName, lastName, phone, dob, dateOfJoining, gender, and the embedded information object.

### PATCH /api/teachers/:id/status

Request:

~~~json
{ "status": "Active" }
~~~

Allowed values: Active and Inactive.

## Academic-session commands

### POST /api/academic-years

Request:

~~~json
{
  "name": "2026-2027",
  "startDate": "2026-04-01",
  "endDate": "2027-03-31"
}
~~~

### POST /api/academic-years/:id/close

No body. In one PostgreSQL transaction, closes the session, creates idempotent normalized carry-forward entries for active students with unpaid charges, and marks students with unpaid charges who are not currently Active as `LEFT_WITH_DUE`.

Response includes `carryForwardCount`, `leftWithDueCount`, and `nextAcademicSessionId`.

### POST /api/academic-year-system/create-next

No body. Finds the latest session by start date and inserts a one-year-shifted session.

### POST /api/academic-years/:id/run-promotion

No body. Reads class and student identity from MongoDB, updates students, creates next-session ledgers, and locks promotion.

## Fee structure commands

### POST /api/fee-structures

Request:

~~~json
{
  "classId": "Mongo class ObjectId",
  "academicSessionId": "PostgreSQL session UUID"
}
~~~

Creates a DRAFT with an empty JSONB components array.

### POST /api/fee-structures/:id/components

Request:

~~~json
{
  "name": "Tuition",
  "amount": 10000,
  "mandatory": true
}
~~~

The service generates the component ID.

### POST /api/fee-structures/:id/activate

No body. Requires a non-empty component array. Database uniqueness enforces one ACTIVE structure per class/session.

### POST /api/fee-structures/clone

Request:

~~~json
{
  "fromSessionId": "source UUID",
  "toSessionId": "target UUID"
}
~~~

Clones structures only for target classes that do not already have a structure.

## Normalized finance commands

These endpoints use the normalized finance tables from `002_financial_model.sql`. They are mounted alongside the legacy ledger endpoints while the frontend is being migrated.

### POST /api/financial-accounts/:studentId

Creates or reactivates the PostgreSQL financial-account projection for a MongoDB student ID. This operation is idempotent.

### GET /api/financial-accounts/:studentId?academicSessionId=<uuid>

Returns the account status, charge balances, carry-forward links, and total outstanding balance. When an academic session is supplied, the result includes that session's charges plus eligible carry-forward balances into that session.

### POST /api/financial-accounts/:studentId/charges

Request:

~~~json
{
  "academicSessionId": "PostgreSQL session UUID",
  "category": "STATIONERY",
  "sourceType": "MANUAL",
  "description": "Mathematics books",
  "amount": 450,
  "dueDate": "2026-06-30"
}
~~~

Supported categories are `TUITION`, `STATIONERY`, `UNIFORM`, `TRIP`, and `OTHER`. Default priorities are stationery, uniform, tuition, other, then trips.

### POST /api/financial-accounts/:studentId/payments

Request:

~~~json
{
  "academicSessionId": "PostgreSQL session UUID",
  "amount": 500,
  "mode": "CASH",
  "collectedBy": "Admin",
  "reference": "optional receipt reference"
}
~~~

The payment and all allocations are committed in one PostgreSQL transaction. Without `purpose`, allocation follows the configured charge priority. Supplying `purpose` directs the payment only to that category.

## Ledger commands

### GET /api/ledgers

Required query:

~~~text
year=<academic session UUID>
~~~

Optional:

~~~text
studentId=<Mongo ObjectId>
~~~

The student-specific response is an array for frontend compatibility.

### POST /api/ledgers

Request:

~~~json
{
  "studentId": "Mongo student ObjectId",
  "classId": "Mongo class ObjectId",
  "academicSessionId": "PostgreSQL session UUID",
  "baseComponents": [
    { "name": "Tuition", "amount": 10000 }
  ]
}
~~~

A non-empty component array is required. The academic session must exist and be open. The route validates ID format but does not perform Mongo existence validation.

### PATCH /api/ledgers/:ledgerId

Request:

~~~json
{
  "baseComponents": [
    { "name": "Tuition", "amount": 10000 }
  ]
}
~~~

Allowed only when no payment exists. The database trigger independently protects already-paid ledgers.

### POST /api/ledgers/:ledgerId/payments

Request:

~~~json
{
  "amount": 5000,
  "mode": "CASH",
  "collectedBy": "Admin",
  "reference": "optional"
}
~~~

Allowed modes: CASH, UPI, BANK, CARD, CHEQUE.

The backend rejects payments above the remaining computed balance, including carry-forward total. It permits late payments against closed years.

### POST /api/ledgers/:ledgerId/adjustments

Request:

~~~json
{
  "type": "DISCOUNT",
  "amount": -1000,
  "reason": "Approved concession",
  "approvedBy": "Admin"
}
~~~

Negative types: DISCOUNT, CONCESSION, WAIVER.
Positive types: EXTRA, LATE_FEE.

The backend rejects adjustment commands for closed sessions.

## Expense commands

### GET /api/expenses

Optional query:

~~~text
category, from, to, limit, offset
~~~

Date values are expected as YYYY-MM-DD.

### POST /api/expenses

Request:

~~~json
{
  "category": "PURCHASE",
  "description": "Books",
  "amount": 10000,
  "expenseDate": "2026-03-12",
  "paidTo": "Supplier",
  "mode": "BANK",
  "recordedBy": "Admin",
  "reference": "optional"
}
~~~

## Report queries

Most reports require a year matching YYYY-YY. The report parameter helper normalizes it to a four-digit end year before querying.

~~~text
GET /api/reports/collection-summary?year=2025-26
GET /api/reports/class-wise-dues?year=2025-26
GET /api/reports/payment-history?year=2025-26&fromDate=2026-01-01&toDate=2026-03-31
GET /api/reports/income?year=2025-26&fromDate=...&toDate=...
GET /api/reports/expenses?year=2025-26&fromDate=...&toDate=...
GET /api/reports/combined?year=2025-26&fromDate=...&toDate=...
GET /api/reports/year-end?year=2025-26
GET /api/reports/pending-fees?year=session UUID
~~~

The report API mixes year labels and session UUIDs: most reports use normalized names, while pending-fees and ledger routes use UUIDs.

## Cross-database enrichment

Finance services query PostgreSQL only. Route handlers call shared/identity-lookup.ts to resolve:

- class IDs to class names;
- student IDs to student names and current class IDs;
- audit performer IDs to user names.

An unknown Mongo ID normally becomes Unknown in the response rather than causing a database failure.
