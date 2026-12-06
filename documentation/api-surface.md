# API Surface Map

The backend mounts route groups in `backend/src/app.ts`. This is the current route inventory.

| API group | Responsibility | Primary storage |
|---|---|---|
| `/api/auth` | Login, registration, logout, current user | MongoDB |
| `/api/students` | Student identity and assignment | MongoDB |
| `/api/classes` | Classes | MongoDB |
| `/api/sections` | Sections and teacher assignment | MongoDB |
| `/api/teachers` | Teacher identity and status | MongoDB |
| `/api/academic-year-system` | Current academic-year state | Mixed/system |
| `/api/academic-years` | Sessions, closure, promotion readiness | PostgreSQL |
| `/api/fee-structures` | Fee structure drafts and activation | PostgreSQL |
| `/api/ledgers` | Ledger reads, payments, adjustments | PostgreSQL |
| `/api/expenses` | School expense records | PostgreSQL |
| `/api/reports` | Income, expenses, dues, year-end reports | PostgreSQL |
| `/api/receipts` | Payment receipt details | PostgreSQL |
| `/api/students/:studentId/receipts` | Student receipt history | PostgreSQL |
| `/api/dashboard` | Administrative dashboard read models | Mixed |
| `/api/system` | Reconciliation, activity, replay, timeline, consistency | Mixed |
| `/health` | Service and database health | Mixed |

## Frontend route areas

The main frontend route definitions are in `frontend/src/App.tsx`.

| Area | Routes |
|---|---|
| Authentication | `/login` |
| Dashboard | `/dashboard`, `/dashboard/admin`, `/dashboard/teacher` |
| Students | `/students`, `/students/:id` |
| Student finance | `/students/:id/statement`, `/receipts/:paymentId` |
| Administration | `/teachers`, `/allclasses`, `/admissionForm`, `/teachersForm` |
| Fees | `/feestructure`, `/dashboard/admin/pending-fees` |
| Expenses and reports | `/expenses`, `/reports/*` |
| Academic operations | `/admin/academic-year`, `/bulkpromotion` |
| Settings | `/settings` |

## Planned API additions

The target financial model will need explicit APIs for:

- Financial account statement
- Individual charges
- Payment allocations and payment purpose
- Carry-forward creation and review
- Student supply catalogue
- Student supply orders and issue confirmation
- Inventory movements
- Returns and exchanges
- Optional trip registration
- Cross-database reconciliation
