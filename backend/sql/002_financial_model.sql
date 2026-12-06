-- 002_financial_model.sql
-- Normalized financial model for the clean-cutover implementation.
--
-- This migration is additive. The legacy JSONB ledger tables from 001_init.sql
-- remain available until the application has been moved to this model.

SET search_path TO public;

-- The finance service owns this small cross-database projection. Identity and
-- profile details remain in MongoDB; student_id is the stable Mongo identity.
CREATE TABLE IF NOT EXISTS public.student_financial_accounts (
    student_id text PRIMARY KEY,
    status text NOT NULL DEFAULT 'ACTIVE',
    left_at timestamp with time zone,
    resolved_at timestamp with time zone,
    resolution_reason text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT student_financial_accounts_status_check CHECK (
        status = ANY (ARRAY[
            'ACTIVE'::text,
            'LEFT_WITH_DUE'::text,
            'SETTLED'::text,
            'WRITTEN_OFF'::text
        ])
    )
);

CREATE TABLE IF NOT EXISTS public.financial_charges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id text NOT NULL
        REFERENCES public.student_financial_accounts(student_id) ON DELETE RESTRICT,
    academic_session_id uuid NOT NULL
        REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
    category text NOT NULL,
    source_type text NOT NULL,
    source_entity_id uuid,
    description text NOT NULL,
    amount numeric(12,2) NOT NULL,
    priority integer NOT NULL,
    due_date date,
    voided_at timestamp with time zone,
    void_reason text,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT financial_charges_category_check CHECK (
        category = ANY (ARRAY[
            'TUITION'::text,
            'STATIONERY'::text,
            'UNIFORM'::text,
            'TRIP'::text,
            'OTHER'::text
        ])
    ),
    CONSTRAINT financial_charges_source_type_check CHECK (
        source_type = ANY (ARRAY[
            'FEE_STRUCTURE'::text,
            'MANUAL'::text,
            'SUPPLY_ORDER_ITEM'::text,
            'TRIP_REGISTRATION'::text
        ])
    ),
    CONSTRAINT financial_charges_amount_check CHECK (amount > 0),
    CONSTRAINT financial_charges_priority_check CHECK (priority > 0),
    CONSTRAINT financial_charges_void_check CHECK (
        (voided_at IS NULL AND void_reason IS NULL)
        OR
        (voided_at IS NOT NULL AND void_reason IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS public.financial_charge_adjustments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    charge_id uuid NOT NULL
        REFERENCES public.financial_charges(id) ON DELETE RESTRICT,
    type text NOT NULL,
    amount numeric(12,2) NOT NULL,
    reason text NOT NULL,
    approved_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT financial_charge_adjustments_type_check CHECK (
        type = ANY (ARRAY[
            'DISCOUNT'::text,
            'CONCESSION'::text,
            'WAIVER'::text,
            'EXTRA'::text,
            'LATE_FEE'::text
        ])
    ),
    CONSTRAINT financial_charge_adjustments_amount_check CHECK (amount <> 0),
    CONSTRAINT financial_charge_adjustments_sign_check CHECK (
        (
            type = ANY (ARRAY[
                'DISCOUNT'::text,
                'CONCESSION'::text,
                'WAIVER'::text
            ])
            AND amount < 0
        )
        OR
        (
            type = ANY (ARRAY[
                'EXTRA'::text,
                'LATE_FEE'::text
            ])
            AND amount > 0
        )
    )
);

CREATE TABLE IF NOT EXISTS public.financial_payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id text NOT NULL
        REFERENCES public.student_financial_accounts(student_id) ON DELETE RESTRICT,
    amount numeric(12,2) NOT NULL,
    mode text NOT NULL,
    reference text,
    collected_by text NOT NULL,
    received_at timestamp with time zone NOT NULL DEFAULT now(),
    voided_at timestamp with time zone,
    void_reason text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT financial_payments_amount_check CHECK (amount > 0),
    CONSTRAINT financial_payments_mode_check CHECK (
        mode = ANY (ARRAY[
            'CASH'::text,
            'UPI'::text,
            'BANK'::text,
            'CARD'::text,
            'CHEQUE'::text
        ])
    ),
    CONSTRAINT financial_payments_void_check CHECK (
        (voided_at IS NULL AND void_reason IS NULL)
        OR
        (voided_at IS NOT NULL AND void_reason IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS public.payment_allocations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id uuid NOT NULL
        REFERENCES public.financial_payments(id) ON DELETE RESTRICT,
    charge_id uuid NOT NULL
        REFERENCES public.financial_charges(id) ON DELETE RESTRICT,
    amount numeric(12,2) NOT NULL,
    allocated_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT payment_allocations_amount_check CHECK (amount > 0),
    CONSTRAINT uq_payment_charge_allocation UNIQUE (payment_id, charge_id)
);

-- A carry-forward is a view of the original unpaid charge in a later session,
-- not a second debt. Payments continue to allocate to the original charge.
CREATE TABLE IF NOT EXISTS public.financial_carry_forwards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_charge_id uuid NOT NULL
        REFERENCES public.financial_charges(id) ON DELETE RESTRICT,
    student_id text NOT NULL
        REFERENCES public.student_financial_accounts(student_id) ON DELETE RESTRICT,
    from_academic_session_id uuid NOT NULL
        REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
    to_academic_session_id uuid NOT NULL
        REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
    carried_amount numeric(12,2) NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    resolved_at timestamp with time zone,
    CONSTRAINT financial_carry_forwards_amount_check CHECK (carried_amount > 0),
    CONSTRAINT financial_carry_forwards_session_check CHECK (
        from_academic_session_id <> to_academic_session_id
    ),
    CONSTRAINT uq_financial_carry_forward UNIQUE (
        source_charge_id,
        to_academic_session_id
    )
);

CREATE TABLE IF NOT EXISTS public.annual_supply_catalog (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    academic_session_id uuid NOT NULL
        REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
    class_id text NOT NULL,
    item_type text NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    part_name text,
    size text,
    unit_price numeric(12,2) NOT NULL,
    opening_quantity integer NOT NULL DEFAULT 0,
    is_active boolean NOT NULL DEFAULT true,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT annual_supply_catalog_item_type_check CHECK (
        item_type = ANY (ARRAY['STATIONERY'::text, 'UNIFORM'::text])
    ),
    CONSTRAINT annual_supply_catalog_price_check CHECK (unit_price >= 0),
    CONSTRAINT annual_supply_catalog_quantity_check CHECK (opening_quantity >= 0),
    CONSTRAINT uq_annual_supply_catalog_code UNIQUE (academic_session_id, code)
);

CREATE TABLE IF NOT EXISTS public.student_supply_orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id text NOT NULL
        REFERENCES public.student_financial_accounts(student_id) ON DELETE RESTRICT,
    academic_session_id uuid NOT NULL
        REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'DRAFT',
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT student_supply_orders_status_check CHECK (
        status = ANY (ARRAY[
            'DRAFT'::text,
            'ISSUED'::text,
            'PARTIALLY_RETURNED'::text,
            'RETURNED'::text,
            'CANCELLED'::text
        ])
    )
);

CREATE TABLE IF NOT EXISTS public.student_supply_order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL
        REFERENCES public.student_supply_orders(id) ON DELETE RESTRICT,
    catalog_item_id uuid
        REFERENCES public.annual_supply_catalog(id) ON DELETE RESTRICT,
    financial_charge_id uuid UNIQUE
        REFERENCES public.financial_charges(id) ON DELETE RESTRICT,
    item_type text NOT NULL,
    item_name_snapshot text NOT NULL,
    part_name_snapshot text,
    size_snapshot text,
    unit_price_snapshot numeric(12,2) NOT NULL,
    quantity integer NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT student_supply_order_items_type_check CHECK (
        item_type = ANY (ARRAY['STATIONERY'::text, 'UNIFORM'::text])
    ),
    CONSTRAINT student_supply_order_items_price_check CHECK (unit_price_snapshot >= 0),
    CONSTRAINT student_supply_order_items_quantity_check CHECK (quantity > 0)
);

CREATE TABLE IF NOT EXISTS public.supply_inventory_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    catalog_item_id uuid NOT NULL
        REFERENCES public.annual_supply_catalog(id) ON DELETE RESTRICT,
    order_item_id uuid
        REFERENCES public.student_supply_order_items(id) ON DELETE RESTRICT,
    exchange_group_id uuid,
    movement_type text NOT NULL,
    quantity_delta integer NOT NULL,
    reason text,
    performed_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT supply_inventory_movements_type_check CHECK (
        movement_type = ANY (ARRAY[
            'RECEIPT'::text,
            'ISSUE'::text,
            'RETURN'::text,
            'EXCHANGE_OUT'::text,
            'EXCHANGE_IN'::text,
            'ADJUSTMENT'::text
        ])
    ),
    CONSTRAINT supply_inventory_movements_quantity_check CHECK (quantity_delta <> 0)
);

CREATE TABLE IF NOT EXISTS public.trip_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    academic_session_id uuid NOT NULL
        REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
    name text NOT NULL,
    description text,
    trip_date date,
    fee numeric(12,2) NOT NULL,
    registration_deadline date,
    status text NOT NULL DEFAULT 'DRAFT',
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT trip_events_fee_check CHECK (fee >= 0),
    CONSTRAINT trip_events_status_check CHECK (
        status = ANY (ARRAY[
            'DRAFT'::text,
            'OPEN'::text,
            'CLOSED'::text,
            'CANCELLED'::text
        ])
    )
);

CREATE TABLE IF NOT EXISTS public.trip_registrations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_event_id uuid NOT NULL
        REFERENCES public.trip_events(id) ON DELETE RESTRICT,
    student_id text NOT NULL
        REFERENCES public.student_financial_accounts(student_id) ON DELETE RESTRICT,
    financial_charge_id uuid UNIQUE
        REFERENCES public.financial_charges(id) ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'REGISTERED',
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT trip_registrations_status_check CHECK (
        status = ANY (ARRAY[
            'REGISTERED'::text,
            'CANCELLED'::text,
            'ATTENDED'::text,
            'REFUNDED'::text
        ])
    ),
    CONSTRAINT uq_trip_registration_student UNIQUE (trip_event_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_financial_charges_student_session
    ON public.financial_charges (student_id, academic_session_id);

CREATE INDEX IF NOT EXISTS idx_financial_charges_open_priority
    ON public.financial_charges (student_id, priority, created_at)
    WHERE voided_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_financial_charge_adjustments_charge
    ON public.financial_charge_adjustments (charge_id);

CREATE INDEX IF NOT EXISTS idx_financial_payments_student_received
    ON public.financial_payments (student_id, received_at);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_charge
    ON public.payment_allocations (charge_id);

CREATE INDEX IF NOT EXISTS idx_financial_carry_forwards_destination
    ON public.financial_carry_forwards (student_id, to_academic_session_id);

CREATE INDEX IF NOT EXISTS idx_annual_supply_catalog_class
    ON public.annual_supply_catalog (academic_session_id, class_id, item_type)
    WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_student_supply_orders_student_session
    ON public.student_supply_orders (student_id, academic_session_id);

CREATE INDEX IF NOT EXISTS idx_supply_inventory_movements_item
    ON public.supply_inventory_movements (catalog_item_id, created_at);

CREATE INDEX IF NOT EXISTS idx_trip_events_session
    ON public.trip_events (academic_session_id, status);

-- Keep the migration rerunnable if a SQL editor stopped after creating a view.
DROP VIEW IF EXISTS public.student_financial_balances;
DROP VIEW IF EXISTS public.financial_charge_balances;

CREATE VIEW public.financial_charge_balances AS
SELECT
    c.id AS charge_id,
    c.student_id,
    c.academic_session_id,
    c.category,
    c.source_type,
    c.source_entity_id,
    c.description,
    c.amount,
    COALESCE(a.adjustments_total, 0)::numeric(12,2) AS adjustments_total,
    COALESCE(p.allocated_total, 0)::numeric(12,2) AS allocated_total,
    GREATEST(
        c.amount + COALESCE(a.adjustments_total, 0) - COALESCE(p.allocated_total, 0),
        0
    )::numeric(12,2) AS outstanding_amount,
    c.priority,
    c.due_date,
    c.voided_at,
    c.created_at
FROM public.financial_charges c
LEFT JOIN (
    SELECT charge_id, SUM(amount) AS adjustments_total
    FROM public.financial_charge_adjustments
    GROUP BY charge_id
) a ON a.charge_id = c.id
LEFT JOIN (
    SELECT pa.charge_id, SUM(pa.amount) AS allocated_total
    FROM public.payment_allocations pa
    JOIN public.financial_payments fp ON fp.id = pa.payment_id
    WHERE fp.voided_at IS NULL
    GROUP BY pa.charge_id
) p ON p.charge_id = c.id;

CREATE VIEW public.student_financial_balances AS
SELECT
    sfa.student_id,
    sfa.status,
    COALESCE(SUM(fcb.outstanding_amount) FILTER (WHERE fcb.voided_at IS NULL), 0)::numeric(12,2)
        AS outstanding_amount,
    COUNT(fcb.charge_id) FILTER (
        WHERE fcb.voided_at IS NULL AND fcb.outstanding_amount > 0
    ) AS open_charge_count
FROM public.student_financial_accounts sfa
LEFT JOIN public.financial_charge_balances fcb
    ON fcb.student_id = sfa.student_id
GROUP BY sfa.student_id, sfa.status;
