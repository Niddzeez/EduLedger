# Change-Impact Matrix

Use this page before modifying a domain. It identifies the areas that should be inspected and tested together.

| Change | Backend | Database | Frontend | Reports | Consistency checks |
|---|---|---|---|---|---|
| Payment allocation | Ledger/payment services, receipt routes | Payments, allocations, charges | Student details, receipts | Collection, dues, statements | Payment total and charge balance |
| Carry-forward | Academic-year service | Sessions, charges, carry-forward links | Year close and student statement | Old-year and current-year dues | No duplicate debt |
| Student class change | Student routes, identity lookup | Current enrollment snapshot | Student/class screens | Class-wise dues | Historical charges unchanged |
| Fee structure | Fee structure service/routes | Fee structures and constraints | Fee structure page | Expected-versus-collected | One active structure |
| Supplies | Supply/order/inventory services | Catalogue, orders, charges, movements | Student supplies window | Supply sales and stock | Issue/order/stock agreement |
| Uniform exchange | Return service | Returns, inventory, credits/charges | Exchange window | Return and credit reports | Original issue immutable |
| Trip fees | Trip service | Trips, registrations, charges | Trip registration | Trip collection | Optional charge isolation |
| Expense changes | Expense service | Expenses and session scope | Expense pages | Income/expense reports | Session/date scope |
| Student deletion/status | Identity service | Account references | Student pages | Outstanding dues | No orphan financial account |

## Minimum change checklist

Before merging a change, verify:

- The source-of-truth database is still unambiguous.
- The API contract is updated.
- The relevant workflow diagram is updated.
- Historical financial data remains immutable.
- MongoDB/PostgreSQL references are validated.
- Reports include the new data correctly.
- Audit events cover the mutation.
- A reconciliation test exists for cross-database effects.
