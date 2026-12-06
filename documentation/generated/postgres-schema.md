# Generated PostgreSQL Schema Inventory

This file is generated from all SQL files under backend/sql/.

## Entity relationship diagram

~~~mermaid
erDiagram
    academic_sessions {
        id uuid
        name text
        start_date date
        end_date date
        is_closed boolean
        closed_at timestamp
        created_at timestamp
        is_promotion_locked boolean
    }
    fee_structures {
        id uuid
        class_id text
        academic_session_id uuid
        status text
        components jsonb
        created_at timestamp
        version integer
    }
    student_fee_ledgers {
        id uuid
        student_id text
        class_id text
        academic_session_id uuid
        base_components jsonb
        created_at timestamp
    }
    ledger_adjustments {
        id uuid
        ledger_id uuid
        type text
        amount numeric(10,2)
        reason text
        approved_by text
        created_at timestamp
    }
    payments {
        id uuid
        ledger_id uuid
        student_id text
        amount numeric(10,2)
        mode text
        reference text
        collected_by text
        created_at timestamp
    }
    expenses {
        id uuid
        category text
        description text
        amount numeric(10,2)
        expense_date date
        paid_to text
        mode text
        recorded_by text
        reference text
        recorded_at timestamp
    }
    financial_audits {
        id uuid
        event_type text
        entity_type text
        entity_id uuid
        performed_by text
        metadata jsonb
        created_at timestamp
    }
    carry_forward_entries {
        id UUID
        from_ledger_id UUID
        to_ledger_id UUID
        student_id TEXT
        from_academic_session_id UUID
        to_academic_session_id UUID
        amount NUMERIC(10,2)
        breakdown JSONB
        created_at TIMESTAMP
    }
    student_financial_accounts {
        student_id text
        status text
        left_at timestamp
        resolved_at timestamp
        resolution_reason text
        created_at timestamp
        updated_at timestamp
    }
    financial_charges {
        id uuid
        student_id text
        academic_session_id uuid
        category text
        source_type text
        source_entity_id uuid
        description text
        amount numeric(12,2)
        priority integer
        due_date date
        voided_at timestamp
        void_reason text
        created_by text
        created_at timestamp
    }
    financial_charge_adjustments {
        id uuid
        charge_id uuid
        type text
        amount numeric(12,2)
        reason text
        approved_by text
        created_at timestamp
    }
    financial_payments {
        id uuid
        student_id text
        amount numeric(12,2)
        mode text
        reference text
        collected_by text
        received_at timestamp
        voided_at timestamp
        void_reason text
        created_at timestamp
    }
    payment_allocations {
        id uuid
        payment_id uuid
        charge_id uuid
        amount numeric(12,2)
        allocated_by text
        created_at timestamp
    }
    financial_carry_forwards {
        id uuid
        source_charge_id uuid
        student_id text
        from_academic_session_id uuid
        to_academic_session_id uuid
        carried_amount numeric(12,2)
        created_by text
        created_at timestamp
        resolved_at timestamp
    }
    annual_supply_catalog {
        id uuid
        academic_session_id uuid
        class_id text
        item_type text
        code text
        name text
        part_name text
        size text
        unit_price numeric(12,2)
        opening_quantity integer
        is_active boolean
        created_by text
        created_at timestamp
        updated_at timestamp
    }
    student_supply_orders {
        id uuid
        student_id text
        academic_session_id uuid
        status text
        created_by text
        created_at timestamp
        updated_at timestamp
    }
    student_supply_order_items {
        id uuid
        order_id uuid
        catalog_item_id uuid
        financial_charge_id uuid
        item_type text
        item_name_snapshot text
        part_name_snapshot text
        size_snapshot text
        unit_price_snapshot numeric(12,2)
        quantity integer
        created_at timestamp
    }
    supply_inventory_movements {
        id uuid
        catalog_item_id uuid
        order_item_id uuid
        exchange_group_id uuid
        movement_type text
        quantity_delta integer
        reason text
        performed_by text
        created_at timestamp
    }
    trip_events {
        id uuid
        academic_session_id uuid
        name text
        description text
        trip_date date
        fee numeric(12,2)
        registration_deadline date
        status text
        created_by text
        created_at timestamp
    }
    trip_registrations {
        id uuid
        trip_event_id uuid
        student_id text
        financial_charge_id uuid
        status text
        created_by text
        created_at timestamp
    }
    academic_sessions }o--|| academic_sessions : academic_session_id
    student_fee_ledgers }o--|| academic_sessions : academic_session_id
    ledger_adjustments }o--|| student_fee_ledgers : ledger_id
    payments }o--|| student_fee_ledgers : ledger_id
    carry_forward_entries }o--|| student_fee_ledgers : NULL
    carry_forward_entries }o--|| student_fee_ledgers : UUID
    carry_forward_entries }o--|| academic_sessions : NULL
    carry_forward_entries }o--|| academic_sessions : NULL
    financial_charges }o--|| student_financial_accounts : NULL
    financial_charges }o--|| academic_sessions : NULL
    financial_charge_adjustments }o--|| financial_charges : NULL
    financial_payments }o--|| student_financial_accounts : NULL
    payment_allocations }o--|| financial_payments : NULL
    payment_allocations }o--|| financial_charges : NULL
    financial_carry_forwards }o--|| financial_charges : NULL
    financial_carry_forwards }o--|| student_financial_accounts : NULL
    financial_carry_forwards }o--|| academic_sessions : NULL
    financial_carry_forwards }o--|| academic_sessions : NULL
    annual_supply_catalog }o--|| academic_sessions : NULL
    student_supply_orders }o--|| student_financial_accounts : NULL
    student_supply_orders }o--|| academic_sessions : NULL
    student_supply_order_items }o--|| student_supply_orders : NULL
    student_supply_order_items }o--|| annual_supply_catalog : uuid
    student_supply_order_items }o--|| financial_charges : UNIQUE
    supply_inventory_movements }o--|| annual_supply_catalog : NULL
    supply_inventory_movements }o--|| student_supply_order_items : uuid
    trip_events }o--|| academic_sessions : NULL
    trip_registrations }o--|| trip_events : NULL
    trip_registrations }o--|| student_financial_accounts : NULL
    trip_registrations }o--|| financial_charges : UNIQUE
~~~

## Tables

| Table | Columns detected |
| --- | --- |
| academic_sessions | id uuid, name text, start_date date, end_date date, is_closed boolean, closed_at timestamp, created_at timestamp, is_promotion_locked boolean |
| fee_structures | id uuid, class_id text, academic_session_id uuid, status text, components jsonb, created_at timestamp, version integer |
| student_fee_ledgers | id uuid, student_id text, class_id text, academic_session_id uuid, base_components jsonb, created_at timestamp |
| ledger_adjustments | id uuid, ledger_id uuid, type text, amount numeric(10,2), reason text, approved_by text, created_at timestamp |
| payments | id uuid, ledger_id uuid, student_id text, amount numeric(10,2), mode text, reference text, collected_by text, created_at timestamp |
| expenses | id uuid, category text, description text, amount numeric(10,2), expense_date date, paid_to text, mode text, recorded_by text, reference text, recorded_at timestamp |
| financial_audits | id uuid, event_type text, entity_type text, entity_id uuid, performed_by text, metadata jsonb, created_at timestamp |
| carry_forward_entries | id UUID, from_ledger_id UUID, to_ledger_id UUID, student_id TEXT, from_academic_session_id UUID, to_academic_session_id UUID, amount NUMERIC(10,2), breakdown JSONB, created_at TIMESTAMP |
| student_financial_accounts | student_id text, status text, left_at timestamp, resolved_at timestamp, resolution_reason text, created_at timestamp, updated_at timestamp |
| financial_charges | id uuid, student_id text, academic_session_id uuid, category text, source_type text, source_entity_id uuid, description text, amount numeric(12,2), priority integer, due_date date, voided_at timestamp, void_reason text, created_by text, created_at timestamp |
| financial_charge_adjustments | id uuid, charge_id uuid, type text, amount numeric(12,2), reason text, approved_by text, created_at timestamp |
| financial_payments | id uuid, student_id text, amount numeric(12,2), mode text, reference text, collected_by text, received_at timestamp, voided_at timestamp, void_reason text, created_at timestamp |
| payment_allocations | id uuid, payment_id uuid, charge_id uuid, amount numeric(12,2), allocated_by text, created_at timestamp |
| financial_carry_forwards | id uuid, source_charge_id uuid, student_id text, from_academic_session_id uuid, to_academic_session_id uuid, carried_amount numeric(12,2), created_by text, created_at timestamp, resolved_at timestamp |
| annual_supply_catalog | id uuid, academic_session_id uuid, class_id text, item_type text, code text, name text, part_name text, size text, unit_price numeric(12,2), opening_quantity integer, is_active boolean, created_by text, created_at timestamp, updated_at timestamp |
| student_supply_orders | id uuid, student_id text, academic_session_id uuid, status text, created_by text, created_at timestamp, updated_at timestamp |
| student_supply_order_items | id uuid, order_id uuid, catalog_item_id uuid, financial_charge_id uuid, item_type text, item_name_snapshot text, part_name_snapshot text, size_snapshot text, unit_price_snapshot numeric(12,2), quantity integer, created_at timestamp |
| supply_inventory_movements | id uuid, catalog_item_id uuid, order_item_id uuid, exchange_group_id uuid, movement_type text, quantity_delta integer, reason text, performed_by text, created_at timestamp |
| trip_events | id uuid, academic_session_id uuid, name text, description text, trip_date date, fee numeric(12,2), registration_deadline date, status text, created_by text, created_at timestamp |
| trip_registrations | id uuid, trip_event_id uuid, student_id text, financial_charge_id uuid, status text, created_by text, created_at timestamp |

## Views

- ledger_summary
- finance_monthly_summary
- financial_charge_balances
- student_financial_balances
- financial_charge_balances
- student_financial_balances
