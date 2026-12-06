# Current Frontend Map

Status: VERIFIED from frontend/src/App.tsx, contexts, routes, pages, and API calls.

## Provider composition

frontend/src/App.tsx nests providers in this order:

~~~text
SystemLogProvider
  AuthProvider
    AcademicYearProvider
      FeeLedgerProvider
        FeeStructureProvider
          ClassProvider
            SectionProvider
              TeacherProvider
                StudentProvider
                  BrowserRouter
                    RequireAuth + role layouts + pages
~~~

FeeLedgerProvider depends on the active academic year. StudentDetails depends on identity contexts, finance contexts, fee structures, and auth permissions.

## Frontend authentication

AuthContext:

- Reads ska_token from local storage.
- Calls GET /api/auth/me on startup if a token exists.
- Removes invalid tokens and redirects through apiClient on 401.
- Calls POST /api/auth/login on login.
- Stores role, name, user ID, and token in memory.
- Logout only removes the local token; the backend blacklist request is not called by the frontend.

RequireAuth protects the application shell. Role-specific layouts are selected from the authenticated role.

## Context-to-API map

### StudentContext

| Context action | API |
|---|---|
| Initial/paginated load | GET /api/students?page=&limit= |
| Add student | POST /api/students |
| Update status | PATCH /api/students/:id/status |
| Assign class/section | PATCH /api/students/:id/assignment |
| Profile update | PATCH /api/students/:id |
| Get one student | GET /api/students/:id |

### ClassContext

- Loads GET /api/classes.
- Creates with POST /api/classes.
- Sorts classes client-side using a fixed Playgroup-to-12 order.

### SectionContext

- Loads all sections with GET /api/sections.
- Creates with POST /api/sections.
- Assigns teacher with PATCH /api/sections/:id/teacher.
- Client-side filters sections by classID in several screens.

### TeacherContext

- Loads GET /api/teachers.
- Creates with POST /api/teachers.
- Updates status with PATCH /api/teachers/:id/status.

### AcademicYearContext

- Loads GET /api/academic-years once.
- Chooses current session by current date, otherwise next session, otherwise first session.
- Changes active session in memory.
- Closes with POST /api/academic-years/:id/close, then reloads sessions.

The initial load maps backend year/status to frontend name/isClosed. The reload inside closeYear assigns the raw API result directly without applying the same mapping, creating a shape mismatch.

### FeeStructureContext

| Action | API |
|---|---|
| Load session structures | GET /api/fee-structures?sessionId= |
| Create draft | POST /api/fee-structures |
| Activate | POST /api/fee-structures/:id/activate |
| Add component | POST /api/fee-structures/:id/components |
| Remove component | DELETE /api/fee-structures/:id/components/:componentId |
| Delete draft | DELETE /api/fee-structures/:id |

It prefers ACTIVE structures but falls back to the first matching structure when no active structure exists.

### FeeLedgerContext

| Action | API |
|---|---|
| Load active-year account summaries | GET /api/financial-accounts?academicSessionId=session UUID |
| Load all expenses | GET /api/expenses |
| Provision account | POST /api/financial-accounts/:studentId |
| Upsert fee-structure charges | POST /api/financial-accounts/:studentId/charges |
| Add adjustment | POST /api/financial-accounts/:studentId/charges/:chargeId/adjustments |
| Add payment and allocate | POST /api/financial-accounts/:studentId/payments |
| Add expense | POST /api/expenses |
| Account, charges, balance, history | GET /api/financial-accounts/:studentId?academicSessionId=session UUID |

The context preserves the old screen-facing ledger method names temporarily, but its data source is now normalized charges, allocations, payments, and adjustments. Synthetic compatibility IDs are used only inside the current UI adapter.

### SystemLogContext

- Loads GET /api/system/activity?limit=50.
- Loads older pages with offset.
- addLog is a no-op compatibility function; logs are backend-derived.

## Frontend route map

| Route | Page | Role exposure |
|---|---|---|
| /login | pages/Auth/Login.tsx | Public |
| /dashboard | DashboardRouter.tsx | Authenticated redirect by role |
| /dashboard/admin | AdminDashboard.tsx | Admin |
| /dashboard/teacher | TeacherDashboard.tsx | Teacher |
| /students | Students.tsx | Admin, teacher |
| /students/:id | StudentDetails.tsx | Admin, teacher |
| /students/:id/statement | FeeStatement.tsx | Admin, teacher |
| /receipts/:paymentId | PaymentReceipt.tsx | Admin, teacher |
| /teachers | Teachers.tsx | Admin |
| /teachers/:id | TeacherDetails.tsx | Admin |
| /admissionForm | AdmissionForm.tsx | Admin |
| /teachersForm | TeacherForm.tsx | Admin |
| /allclasses | Classes.tsx | Admin, teacher |
| /feestructure | FeeStructure.tsx | Admin |
| /expenses | Expenses.tsx | Admin |
| /reports/* | ReportsPage.tsx | Admin |
| /admin/academic-year | AcademicYear.tsx | Admin |
| /bulkpromotion | BulkPromotion.tsx | Admin |
| /dashboard/admin/pending-fees | PendingFees.tsx | Admin |
| /settings | Settings.tsx | Admin |

Several paths are declared inside both shared RoleLayout and role-specific layouts. Navigation should be tested when changing route structure.

## Finance UI behavior

### Student details

StudentDetails:

- Loads the selected student's ledger for the active year.
- Auto-creates or updates a ledger from the active fee structure.
- Displays base total, adjustments, final fee, paid, pending, and status.
- Allows ADMIN adjustment and payment commands.
- Shows payment history and links to receipts.
- Treats closed/past years as read-only through isReadOnly.

The UI displays a closed-year late-settlement warning but disables the payment button because isReadOnly is true. This conflicts with backend behavior, which allows late payments.

### Fee statement and receipt

- FeeStatement fetches full ledger detail and displays annual statement data.
- PaymentReceipt fetches server receipt detail.
- ThermalReciept still uses context data and the legacy frontend receipt-number helper.

Closed years remain read-only for charge adjustments, while normalized payments are allowed as late settlements. The payment form therefore remains available when viewing a closed selected year.

### Reports

ReportsPage uses server-backed components for current income, expense, combined, and year-end reports. Several legacy daily/monthly/half-yearly/yearly components still calculate from FeeLedgerContext arrays locally. This creates two report paths with different data and filtering behavior.

## Frontend-only permissions

frontend/src/auth/permissions.ts exposes UI permission names such as ADD_PAYMENT, ADD_ADJUSTMENT, VIEW_REPORTS, and CLOSE_ACADEMIC_YEAR. These improve UX but do not replace backend authorization.

## Frontend types that are not exact backend contracts

- StudentFeeLedger.academicSessionId is documented as a year-like string, while the API list mapper supplies academic_year rather than the UUID.
- AcademicYearContext expects frontend name/isClosed, while backend returns year/status.
- PaymentMode in context includes CARD on the page, but the context addPayment type omits it.
- Student.academic.discountFeePercent remains in the frontend type although the backend intentionally removed it.
