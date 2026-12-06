-- 003_financial_balance_views.sql
-- Refreshes normalized-finance views after the initial clean-cutover migration.

SET search_path TO public;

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
    COALESCE(
        SUM(fcb.outstanding_amount)
        FILTER (WHERE fcb.voided_at IS NULL),
        0
    )::numeric(12,2) AS outstanding_amount,
    COUNT(fcb.charge_id)
        FILTER (
            WHERE fcb.voided_at IS NULL
              AND fcb.outstanding_amount > 0
        ) AS open_charge_count
FROM public.student_financial_accounts sfa
LEFT JOIN public.financial_charge_balances fcb
    ON fcb.student_id = sfa.student_id
GROUP BY sfa.student_id, sfa.status;
