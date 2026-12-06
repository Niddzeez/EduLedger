# Target Financial Model

## Design principle

The existing annual ledger is a useful foundation, but the long-term source of truth should be individual charges and payment allocations.

```mermaid
erDiagram
    STUDENT_ACCOUNT ||--o{ FINANCIAL_CHARGE : owns
    FINANCIAL_CHARGE ||--o{ PAYMENT_ALLOCATION : receives
    PAYMENT ||--o{ PAYMENT_ALLOCATION : contains
    FINANCIAL_CHARGE ||--o{ CARRY_FORWARD_LINK : carries
    SUPPLY_ORDER ||--o{ SUPPLY_ORDER_ITEM : contains
    SUPPLY_ORDER_ITEM ||--o| FINANCIAL_CHARGE : creates
    SUPPLY_ORDER_ITEM ||--o{ INVENTORY_MOVEMENT : causes

    STUDENT_ACCOUNT {
        string student_id
        string status
    }
    FINANCIAL_CHARGE {
        uuid id
        string category
        decimal amount
        int priority
        string status
    }
    PAYMENT {
        uuid id
        decimal amount
        string method
    }
    PAYMENT_ALLOCATION {
        uuid payment_id
        uuid charge_id
        decimal amount
    }
```

## Carry-forward

Carry-forward should link an unpaid original charge into the next academic session. It should not silently create a second unrelated debt.

Rules:

- Closed years accept late payments.
- Original charge and academic year remain visible.
- The next year can display the balance through a carry-forward link.
- A carry-forward operation is idempotent.
- A student who leaves remains `LEFT_WITH_DUE` until settled, written off, or otherwise resolved.

## Payment priority

Default order:

1. Stationery
2. Uniform
3. Tuition
4. Other mandatory charges
5. Optional trips

An explicit payment purpose may override the default priority.

## Supplies

The yearly catalogue is one logical table scoped by `academic_session_id`, not a new physical database table for every year. Student orders contain snapshots of item names and prices so historical bills remain stable.

Returns and exchanges are separate transactions. The original issue is never edited or deleted.

## Optional trips

Trips are separate events. A trip charge is created only when a student is registered. It does not become part of mandatory annual fees automatically.
