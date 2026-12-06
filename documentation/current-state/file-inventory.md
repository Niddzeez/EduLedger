# Current File Inventory

This is a navigational inventory of executable source.

## Backend

### Composition and configuration

- backend/src/server.ts — dotenv, database startup, HTTP listener, process failure handling
- backend/src/app.ts — CORS, middleware, route mounting
- backend/src/config/mongo.ts — Mongoose connection
- backend/src/config/postgres.ts — PostgreSQL pool and transaction helper
- backend/src/config/tokenBlacklist.ts — in-memory JWT JTI blacklist

### Authentication

- backend/src/auth/routes/auth.routes.ts
- backend/src/auth/services/auth.service.ts
- backend/src/auth/middleware/requireAuth.ts
- backend/src/auth/middleware/requireRole.ts
- backend/src/auth/types.ts

### Identity

- backend/src/identity/models/User.model.ts
- backend/src/identity/models/Student.model.ts
- backend/src/identity/models/Teacher.model.ts
- backend/src/identity/models/Class.model.ts
- backend/src/identity/models/Section.model.ts
- backend/src/identity/routes/*.routes.ts
- backend/src/identity/models/*.mapper.ts
- backend/src/identity/seedClasses.ts

### Finance

- backend/src/finance/services/ledger.service.ts
- backend/src/finance/services/feeStructure.service.ts
- backend/src/finance/services/expense.service.ts
- backend/src/finance/services/report.service.ts
- backend/src/finance/routes/ledgers.routes.ts
- backend/src/finance/routes/feeStructure.routes.ts
- backend/src/finance/routes/expenses.routes.ts
- backend/src/finance/routes/academic-years.routes.ts
- backend/src/finance/routes/reports.routes.ts
- backend/src/finance/routes/receipts.routes.ts
- backend/src/finance/routes/receipt-detail.routes.ts
- backend/src/finance/audit/*
- backend/src/finance/mappers/*
- backend/src/finance/types.ts

### Academic and dashboard

- backend/src/academics/services/academicYear.service.ts
- backend/src/academics/routes/academicYear.routes.ts
- backend/src/dashboard/services/dashboard.service.ts
- backend/src/dashboard/services/bootstrap.service.ts
- backend/src/dashboard/routes/*.routes.ts
- backend/src/system/mappers/dashboard.mapper.ts

### Diagnostics and consistency

- backend/src/system/services/reconciliation.service.ts
- backend/src/system/services/financeConsistency.service.ts
- backend/src/system/services/ledgerReplay.service.ts
- backend/src/system/services/ledgerTimeline.service.ts
- backend/src/system/services/activity.service.ts
- backend/src/system/routes/*.routes.ts

### Shared infrastructure

- backend/src/shared/error.ts — error classes and response mapping
- backend/src/shared/validators.ts — IDs, enums, fields, credentials
- backend/src/shared/identity-lookup.ts — Mongo enrichment called by route layer
- backend/src/shared/report-params.ts — report year/date normalization
- backend/src/shared/observability/* — request IDs, logs, request logger

## Frontend

### Composition and state

- frontend/src/App.tsx — provider tree and routes
- frontend/src/services/apiClient.ts — fetch wrapper, JWT header, 401 redirect
- frontend/src/config/api.ts — backend URL
- frontend/src/auth/RequireAuth.tsx — auth boundary
- frontend/src/auth/permissions.ts — UI permissions
- frontend/src/context/*.tsx — domain state and API commands
- frontend/src/types/* — frontend contracts

### Main page areas

- frontend/src/pages/Auth — login
- frontend/src/pages/Dashboard — admin/teacher dashboards and KPIs
- frontend/src/pages/Students — admission, list, details, statements, certificates
- frontend/src/pages/Teachers — teacher list, form, details
- frontend/src/pages/Class — classes, registers, promotion
- frontend/src/pages/Fees — fee structure, statement, payments, receipts, pending fees
- frontend/src/pages/Expenses — expense entry/list
- frontend/src/pages/Reports — server and legacy local report variants
- frontend/src/pages/Admin — academic-year administration, settings, activity timeline

### Presentation and export

- frontend/src/components/print — report print layouts
- frontend/src/utils/printAdmission.tsx and related files — admission printing
- frontend/src/utils/exportUtils.ts and exportTOCSV.ts — exports
- frontend/src/utils/Backup.ts — frontend backup utility
