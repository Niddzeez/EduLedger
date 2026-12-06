-- Link school expenses to the academic session they belong to.
-- Existing rows remain nullable so this migration is safe before historical
-- expenses are backfilled; all new API-created expenses require this field.
ALTER TABLE public.expenses
    ADD COLUMN IF NOT EXISTS academic_session_id uuid
    REFERENCES public.academic_sessions(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_expenses_academic_session
    ON public.expenses (academic_session_id, expense_date);
