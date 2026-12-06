import { getPool } from "../../config/postgres";

export interface NormalizedPendingRow {
    student_id: string;
    total_fee: number;
    paid_total: number;
    pending: number;
    charge_count: number;
    carried_forward: number;
}

export interface NormalizedStudentBalanceRow {
    student_id: string;
    total_fee: number;
    paid_total: number;
    pending: number;
}

function numberValue(value: unknown): number {
    return Number(value ?? 0);
}

async function sessionRange(sessionId: string) {
    const { rows } = await getPool().query<{
        start_date: string;
        end_date: string;
    }>(
        `SELECT start_date, end_date FROM academic_sessions WHERE id = $1`,
        [sessionId]
    );
    return rows[0] ?? null;
}

/**
 * Normalized reporting primitives. These intentionally read only the new
 * financial tables/views and never fall back to student_fee_ledgers.
 */
export async function getNormalizedPendingFees(
    academicSessionId: string
): Promise<NormalizedPendingRow[]> {
    const { rows } = await getPool().query(
        `WITH due_rows AS (
            SELECT
                fcb.student_id,
                fcb.amount + fcb.adjustments_total AS total_fee,
                fcb.allocated_total AS paid_total,
                fcb.outstanding_amount AS pending,
                1::int AS charge_count,
                0::numeric AS carried_forward
            FROM financial_charge_balances fcb
            WHERE fcb.academic_session_id = $1
              AND fcb.voided_at IS NULL
              AND fcb.outstanding_amount > 0

            UNION ALL

            SELECT
                cf.student_id,
                cf.carried_amount AS total_fee,
                GREATEST(cf.carried_amount - LEAST(cf.carried_amount, fcb.outstanding_amount), 0) AS paid_total,
                LEAST(cf.carried_amount, fcb.outstanding_amount) AS pending,
                1::int AS charge_count,
                cf.carried_amount AS carried_forward
            FROM financial_carry_forwards cf
            JOIN financial_charge_balances fcb ON fcb.charge_id = cf.source_charge_id
            WHERE cf.to_academic_session_id = $1
              AND cf.resolved_at IS NULL
              AND cf.carried_amount > 0
              AND fcb.outstanding_amount > 0
        )
        SELECT
            student_id,
            COALESCE(SUM(total_fee), 0) AS total_fee,
            COALESCE(SUM(paid_total), 0) AS paid_total,
            COALESCE(SUM(pending), 0) AS pending,
            COALESCE(SUM(charge_count), 0)::int AS charge_count,
            COALESCE(SUM(carried_forward), 0) AS carried_forward
        FROM due_rows
        GROUP BY student_id
        HAVING SUM(pending) > 0
        ORDER BY pending DESC, student_id`,
        [academicSessionId]
    );

    return rows.map((row) => ({
        student_id: row.student_id,
        total_fee: numberValue(row.total_fee),
        paid_total: numberValue(row.paid_total),
        pending: numberValue(row.pending),
        charge_count: Number(row.charge_count ?? 0),
        carried_forward: numberValue(row.carried_forward),
    }));
}

async function getNormalizedPendingAggregate(academicSessionId: string) {
    const { rows } = await getPool().query<{
        total_pending: string;
        carried_forward: string;
        students_with_dues: string;
    }>(
        `WITH due_rows AS (
            SELECT fcb.student_id, 0::numeric AS carried_forward,
                   fcb.outstanding_amount AS pending
            FROM financial_charge_balances fcb
            WHERE fcb.academic_session_id = $1
              AND fcb.voided_at IS NULL
              AND fcb.outstanding_amount > 0
            UNION ALL
            SELECT cf.student_id, cf.carried_amount,
                   LEAST(cf.carried_amount, fcb.outstanding_amount)
            FROM financial_carry_forwards cf
            JOIN financial_charge_balances fcb ON fcb.charge_id = cf.source_charge_id
            WHERE cf.to_academic_session_id = $1
              AND cf.resolved_at IS NULL
              AND cf.carried_amount > 0
              AND fcb.outstanding_amount > 0
        )
        SELECT COALESCE(SUM(pending), 0) AS total_pending,
               COALESCE(SUM(carried_forward), 0) AS carried_forward,
               COUNT(DISTINCT student_id)::int AS students_with_dues
        FROM due_rows`,
        [academicSessionId]
    );
    return {
        totalPending: numberValue(rows[0]?.total_pending),
        carriedForward: numberValue(rows[0]?.carried_forward),
        studentsWithDues: Number(rows[0]?.students_with_dues ?? 0),
    };
}

export async function getNormalizedStudentBalances(
    academicSessionId: string
): Promise<NormalizedStudentBalanceRow[]> {
    const { rows } = await getPool().query(
        `WITH balance_rows AS (
            SELECT
                fcb.student_id,
                fcb.amount + fcb.adjustments_total AS total_fee,
                fcb.allocated_total AS paid_total,
                fcb.outstanding_amount AS pending
            FROM financial_charge_balances fcb
            WHERE fcb.academic_session_id = $1
              AND fcb.voided_at IS NULL

            UNION ALL

            SELECT
                cf.student_id,
                cf.carried_amount AS total_fee,
                GREATEST(cf.carried_amount - LEAST(cf.carried_amount, fcb.outstanding_amount), 0) AS paid_total,
                LEAST(cf.carried_amount, fcb.outstanding_amount) AS pending
            FROM financial_carry_forwards cf
            JOIN financial_charge_balances fcb ON fcb.charge_id = cf.source_charge_id
            WHERE cf.to_academic_session_id = $1
              AND cf.resolved_at IS NULL
              AND fcb.outstanding_amount > 0
        )
        SELECT student_id,
               COALESCE(SUM(total_fee), 0) AS total_fee,
               COALESCE(SUM(paid_total), 0) AS paid_total,
               COALESCE(SUM(pending), 0) AS pending
        FROM balance_rows
        GROUP BY student_id
        ORDER BY student_id`,
        [academicSessionId]
    );
    return rows.map((row) => ({
        student_id: row.student_id,
        total_fee: numberValue(row.total_fee),
        paid_total: numberValue(row.paid_total),
        pending: numberValue(row.pending),
    }));
}

export async function getNormalizedSummary(academicSessionId: string) {
    const range = await sessionRange(academicSessionId);
    if (!range) return null;

    const [pendingAggregate, chargeResult, paymentResult, expenseResult, accountResult] = await Promise.all([
        getNormalizedPendingAggregate(academicSessionId),
        getPool().query(
            `SELECT
                COALESCE(SUM(amount), 0) AS total_charged,
                COALESCE(SUM(adjustments_total), 0) AS total_adjustments
             FROM financial_charge_balances
             WHERE academic_session_id = $1
               AND voided_at IS NULL`,
            [academicSessionId]
        ),
        getPool().query(
            `SELECT COALESCE(SUM(pa.amount), 0) AS total_collected
             FROM payment_allocations pa
             JOIN financial_payments fp ON fp.id = pa.payment_id
             JOIN financial_charges fc ON fc.id = pa.charge_id
             LEFT JOIN financial_carry_forwards cf
               ON cf.source_charge_id = fc.id
              AND cf.to_academic_session_id = $1
              AND cf.resolved_at IS NULL
             WHERE fp.voided_at IS NULL
               AND (fc.academic_session_id = $1 OR cf.id IS NOT NULL)`,
            [academicSessionId]
        ),
        getPool().query(
            `SELECT COALESCE(SUM(amount), 0) AS total_expenses
             FROM expenses
             WHERE academic_session_id = $1
                OR (academic_session_id IS NULL
                    AND expense_date >= $2::date AND expense_date <= $3::date)`,
            [academicSessionId, range.start_date, range.end_date]
        ),
        getPool().query(
            `SELECT COUNT(*)::int AS total_students
             FROM student_financial_accounts`,
        ),
    ]);

    const totalCharged = numberValue(chargeResult.rows[0]?.total_charged) + pendingAggregate.carriedForward;
    const totalPending = pendingAggregate.totalPending;
    const totalCollected = numberValue(paymentResult.rows[0]?.total_collected);
    const totalExpenses = numberValue(expenseResult.rows[0]?.total_expenses);

    return {
        totalStudents: Number(accountResult.rows[0]?.total_students ?? 0),
        totalCharged,
        totalCollected,
        totalPending,
        totalAdjustments: numberValue(chargeResult.rows[0]?.total_adjustments),
        totalExpenses,
        netBalance: totalCollected - totalExpenses,
        studentsWithDues: pendingAggregate.studentsWithDues,
    };
}

export async function getNormalizedIncome(
    academicSessionId: string,
    fromDate?: string,
    toDate?: string
) {
    const conditions = [
        `(fc.academic_session_id = $1 OR cf.id IS NOT NULL)`,
        `fp.voided_at IS NULL`,
    ];
    const params: unknown[] = [academicSessionId];

    if (fromDate) {
        params.push(fromDate);
        conditions.push(`fp.received_at >= $${params.length}::date`);
    }
    if (toDate) {
        params.push(toDate);
        conditions.push(`fp.received_at < ($${params.length}::date + interval '1 day')`);
    }

    const { rows } = await getPool().query(
        `SELECT
            fp.id,
            fp.student_id,
            COALESCE(SUM(pa.amount), 0) AS amount,
            fp.mode,
            fp.collected_by,
            fp.reference,
            fp.received_at
         FROM financial_payments fp
         JOIN payment_allocations pa ON pa.payment_id = fp.id
         JOIN financial_charges fc ON fc.id = pa.charge_id
         LEFT JOIN financial_carry_forwards cf
           ON cf.source_charge_id = fc.id
          AND cf.to_academic_session_id = $1
          AND cf.resolved_at IS NULL
         WHERE ${conditions.join(" AND ")}
         GROUP BY fp.id, fp.student_id, fp.mode, fp.collected_by,
                  fp.reference, fp.received_at
         ORDER BY fp.received_at DESC, fp.id`,
        params
    );

    return rows.map((row) => ({
        id: row.id,
        student_id: row.student_id,
        amount: numberValue(row.amount),
        mode: row.mode,
        collected_by: row.collected_by,
        reference: row.reference,
        received_at: new Date(row.received_at).toISOString(),
    }));
}

export async function getNormalizedMonthlyCollections(academicSessionId: string) {
    const { rows } = await getPool().query(
        `SELECT
            TO_CHAR(DATE_TRUNC('month', fp.received_at), 'Mon YYYY') AS month,
            COALESCE(SUM(pa.amount), 0) AS total
         FROM financial_payments fp
         JOIN payment_allocations pa ON pa.payment_id = fp.id
         JOIN financial_charges fc ON fc.id = pa.charge_id
         LEFT JOIN financial_carry_forwards cf
           ON cf.source_charge_id = fc.id
          AND cf.to_academic_session_id = $1
          AND cf.resolved_at IS NULL
         WHERE fp.voided_at IS NULL
           AND (fc.academic_session_id = $1 OR cf.id IS NOT NULL)
         GROUP BY DATE_TRUNC('month', fp.received_at)
         ORDER BY DATE_TRUNC('month', fp.received_at)`,
        [academicSessionId]
    );
    return rows.map((row) => ({ month: row.month, total: numberValue(row.total) }));
}

export async function getNormalizedExpenses(
    academicSessionId: string,
    fromDate?: string,
    toDate?: string
) {
    const range = await sessionRange(academicSessionId);
    if (!range) return null;

    const conditions = [
        "(academic_session_id = $1 OR (academic_session_id IS NULL AND expense_date >= $2::date AND expense_date <= $3::date))",
    ];
    const params: unknown[] = [academicSessionId, range.start_date, range.end_date];
    if (fromDate) {
        params.push(fromDate);
        conditions.push(`expense_date >= $${params.length}::date`);
    }
    if (toDate) {
        params.push(toDate);
        conditions.push(`expense_date <= $${params.length}::date`);
    }

    const { rows } = await getPool().query(
        `SELECT * FROM expenses WHERE ${conditions.join(" AND ")} ORDER BY expense_date DESC`,
        params
    );
    return {
        totalExpenses: rows.reduce((sum, row) => sum + numberValue(row.amount), 0),
        expenses: rows,
    };
}
