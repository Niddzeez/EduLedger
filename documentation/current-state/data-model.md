# Current Data Model

Status: VERIFIED from Mongoose schemas and backend/sql/001_init.sql.

## MongoDB collections

MongoDB is used through Mongoose in backend/src/identity/models.

### users

- name, required string
- email, required unique lowercased string
- passwordHash, required string
- role: ADMIN or TEACHER
- status: ACTIVE or INACTIVE
- timestamps

### students

- firstName, lastName, gender, dateOfBirth, phoneNumber, nationality
- classID and sectionID as strings referencing Mongo IDs
- contact and demographic fields
- embedded address document
- embedded father and mother documents
- embedded academic document containing admission date, previous school, and roll number
- status: Active, Inactive, Alumni, Transferred, Withdrawn, Expelled
- totalSiblings and pictureUrl
- timestamps

The Student schema intentionally does not store financial data. The frontend Student type still contains a legacy optional discountFeePercent field inside AcademicInfo, but the backend schema does not.

### classes

- ClassName, required, trimmed, unique string
- timestamps

### sections

- classID, required string
- name, required trimmed string
- optional classTeacherID
- unique index on classID and name
- timestamps

### teachers

- firstName, lastName, phone
- dob and dateOfJoining
- optional email
- status Active or Inactive
- gender
- required embedded information document
- optional currentClass document with className and section
- timestamps

## PostgreSQL tables

### academic_sessions

- id UUID primary key
- name unique academic-year label
- start_date and end_date
- is_closed and closed_at
- created_at
- is_promotion_locked

Checks require end_date > start_date and make closed_at agree with is_closed.

### fee_structures

- id UUID primary key
- class_id text containing Mongo class ID
- academic_session_id PostgreSQL FK
- status DRAFT or ACTIVE
- components JSONB array
- created_at
- version integer

A partial unique index permits only one ACTIVE structure per class/session.

### student_fee_ledgers

- id UUID primary key
- student_id text containing Mongo student ID
- class_id text containing Mongo class ID
- academic_session_id PostgreSQL FK
- base_components JSONB snapshot
- created_at

Unique constraint: one ledger per student/session.

A trigger prevents base_components from changing after any payment exists.

### ledger_adjustments

- id UUID
- ledger_id FK with ON DELETE RESTRICT
- type: DISCOUNT, CONCESSION, WAIVER, EXTRA, LATE_FEE
- signed amount
- reason and approved_by
- created_at

Database checks enforce negative amounts for discounts/concessions/waivers and positive amounts for extras/late fees.

### payments

- id UUID
- ledger_id FK with ON DELETE RESTRICT
- denormalized student_id text
- positive amount
- mode CASH, UPI, BANK, CARD, or CHEQUE
- optional reference
- collected_by
- created_at

There is no payment-allocation table. A payment currently belongs to exactly one annual ledger.

### expenses

- id UUID
- category SALARY, UTILITY, MAINTENANCE, PURCHASE, or OTHER
- description and positive amount
- expense_date
- paid_to
- mode CASH, BANK, or UPI
- recorded_by, optional reference, recorded_at

There is no academic_session_id column in the repository schema.

### financial_audits

- id UUID
- event_type
- entity_type
- entity_id UUID
- performed_by
- metadata JSONB
- created_at

Code event types:

~~~text
LEDGER_CREATED
PAYMENT_RECORDED
ADJUSTMENT_ADDED
EXPENSE_CREATED
ACADEMIC_YEAR_CLOSED
LEDGER_BASE_COMPONENTS_UPDATED
~~~

### carry_forward_entries

- id UUID
- from_ledger_id required FK
- optional to_ledger_id FK with ON DELETE SET NULL
- student_id text
- source and destination session FKs
- positive amount
- breakdown JSONB
- created_at

Unique constraint: one entry per student/source session/destination session.

The table exists and read-side helper logic exists, but no complete API/service workflow was found that creates entries during year closing.

## PostgreSQL views

### ledger_summary

Derived fields:

~~~text
base_total        = sum(amount in base_components JSONB)
adjustments_total = sum(ledger_adjustments.amount)
paid_total        = sum(payments.amount)
~~~

It also exposes academic_year and is_closed by joining academic_sessions.

### finance_monthly_summary

A materialized view generates months from every academic session and aggregates:

- income by payment created_at
- expenses by expense_date falling inside session dates
- net total

The repository definition includes WITH NO DATA. No refresh operation was found in application code.

## Cross-database links

~~~mermaid
erDiagram
    MONGO_STUDENT ||--o{ PG_STUDENT_FEE_LEDGER : student_id_text
    MONGO_CLASS ||--o{ PG_FEE_STRUCTURE : class_id_text
    MONGO_CLASS ||--o{ PG_STUDENT_FEE_LEDGER : class_id_text
    PG_ACADEMIC_SESSION ||--o{ PG_FEE_STRUCTURE : scopes
    PG_ACADEMIC_SESSION ||--o{ PG_STUDENT_FEE_LEDGER : scopes
    PG_STUDENT_FEE_LEDGER ||--o{ PG_LEDGER_ADJUSTMENT : contains
    PG_STUDENT_FEE_LEDGER ||--o{ PG_PAYMENT : contains
~~~

Mongo-to-PostgreSQL relationships are application-enforced only. PostgreSQL cannot reject a nonexistent Mongo student or class through a foreign key.
