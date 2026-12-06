import { getPool, withTransaction } from "../../config/postgres";
import {
    ConflictError,
    NotFoundError,
    UnprocessableError,
} from "../../shared/error";
import type { PaymentMode } from "../../shared/validators";
import { logFinancialEvent } from "../audit/audit.service";

export type ChargeCategory = "TUITION" | "STATIONERY" | "UNIFORM" | "TRIP" | "OTHER";
export type ChargeSourceType =
    | "FEE_STRUCTURE"
    | "MANUAL"
    | "SUPPLY_ORDER_ITEM"
    | "TRIP_REGISTRATION";

export const DEFAULT_CHARGE_PRIORITY: Record<ChargeCategory, number> = {
    STATIONERY: 10,
    UNIFORM: 20,
    TUITION: 30,
    OTHER: 40,
    TRIP: 50,
};

export interface NormalizedCharge {
    id: string;
    studentId: string;
    academicSessionId: string;
    academicSessionName: string;
    category: ChargeCategory;
    sourceType: ChargeSourceType;
    sourceEntityId: string | null;
    description: string;
    amount: number;
    adjustmentsTotal: number;
    allocatedTotal: number;
    outstandingAmount: number;
    priority: number;
    dueDate: string | null;
    voidedAt: string | null;
    createdAt: string;
}

export interface NormalizedPayment {
    id: string;
    studentId: string;
    amount: number;
    mode: PaymentMode;
    reference: string | null;
    collectedBy: string;
    receivedAt: string;
    allocations: Array<{
        chargeId: string;
        amount: number;
        category: ChargeCategory;
        description: string;
    }>;
}

export interface NormalizedAdjustment {
    id: string;
    chargeId: string;
    type: "DISCOUNT" | "CONCESSION" | "WAIVER" | "EXTRA" | "LATE_FEE";
    amount: number;
    reason: string;
    approvedBy: string;
    createdAt: string;
}

const toNumber = (value: string | number | null | undefined): number =>
    value === null || value === undefined ? 0 : Number(value);

const toIso = (value: Date | string | null): string | null => {
    if (value === null) return null;
    return value instanceof Date ? value.toISOString() : String(value);
};

function assertPositiveAmount(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
        throw new UnprocessableError("Amount must be a positive finite number");
    }
}

export async function provisionFinancialAccount(studentId: string): Promise<{
    studentId: string;
    status: string;
    leftAt: string | null;
    resolvedAt: string | null;
}> {
    const { rows } = await getPool().query<{
        student_id: string;
        status: string;
        left_at: Date | null;
        resolved_at: Date | null;
    }>(
        `INSERT INTO student_financial_accounts (student_id)
         VALUES ($1)
         ON CONFLICT (student_id) DO UPDATE
           SET updated_at = now()
         RETURNING student_id, status, left_at, resolved_at`,
        [studentId]
    );

    const row = rows[0];
    return {
        studentId: row.student_id,
        status: row.status,
        leftAt: toIso(row.left_at),
        resolvedAt: toIso(row.resolved_at),
    };
}

export async function createNormalizedCharge(input: {
    studentId: string;
    academicSessionId: string;
    category: ChargeCategory;
    sourceType: ChargeSourceType;
    sourceEntityId?: string;
    description: string;
    amount: number;
    priority?: number;
    dueDate?: string;
    createdBy: string;
}): Promise<NormalizedCharge> {
    assertPositiveAmount(input.amount);

    const result = await withTransaction(async (client) => {
        const { rows: accountRows } = await client.query(
            `SELECT student_id
             FROM student_financial_accounts
             WHERE student_id = $1
             FOR UPDATE`,
            [input.studentId]
        );

        if (accountRows.length === 0) {
            throw new NotFoundError("Student financial account", input.studentId);
        }

        const { rows: sessionRows } = await client.query<{
            id: string;
            name: string;
            is_closed: boolean;
        }>(
            `SELECT id, name, is_closed
             FROM academic_sessions
             WHERE id = $1`,
            [input.academicSessionId]
        );

        const session = sessionRows[0];
        if (!session) throw new NotFoundError("Academic session", input.academicSessionId);
        if (session.is_closed) {
            throw new UnprocessableError(
                `Academic year '${session.name}' is closed. New charges cannot be created.`
            );
        }

        const { rows } = await client.query<{
            id: string;
            student_id: string;
            academic_session_id: string;
            category: ChargeCategory;
            source_type: ChargeSourceType;
            source_entity_id: string | null;
            description: string;
            amount: string;
            priority: number;
            due_date: string | null;
            voided_at: Date | null;
            created_at: Date;
        }>(
            `INSERT INTO financial_charges
                (student_id, academic_session_id, category, source_type,
                 source_entity_id, description, amount, priority, due_date, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             RETURNING id, student_id, academic_session_id, category, source_type,
                       source_entity_id, description, amount, priority, due_date,
                       voided_at, created_at`,
            [
                input.studentId,
                input.academicSessionId,
                input.category,
                input.sourceType,
                input.sourceEntityId ?? null,
                input.description.trim(),
                input.amount,
                input.priority ?? DEFAULT_CHARGE_PRIORITY[input.category],
                input.dueDate ?? null,
                input.createdBy,
            ]
        );

        const charge = rows[0];
        return {
            ...charge,
            academic_session_name: session.name,
            adjustments_total: 0,
            allocated_total: 0,
            outstanding_amount: charge.amount,
        };
    });

    await logFinancialEvent(
        "NORMALIZED_CHARGE_CREATED",
        "FINANCIAL_CHARGE",
        result.id,
        input.createdBy,
        {
            studentId: input.studentId,
            academicSessionId: input.academicSessionId,
            category: input.category,
            amount: input.amount,
        }
    );

    return mapCharge(result);
}

export async function getFinancialAccountSummaries(academicSessionId: string): Promise<Array<{
    studentId: string;
    status: string;
    outstandingAmount: number;
    openChargeCount: number;
}>> {
    const { rows } = await getPool().query<{
        student_id: string;
        status: string;
        outstanding_amount: string;
        open_charge_count: string;
    }>(
        `SELECT
             sfa.student_id,
             sfa.status,
             COALESCE(
                 SUM(
                     CASE
                         WHEN c.academic_session_id = $1
                             THEN fcb.outstanding_amount
                         ELSE LEAST(fcb.outstanding_amount, cf.carried_amount)
                     END
                 ) FILTER (
                     WHERE fcb.charge_id IS NOT NULL
                       AND fcb.voided_at IS NULL
                       AND fcb.outstanding_amount > 0
                       AND (
                           c.academic_session_id = $1
                           OR cf.id IS NOT NULL
                       )
                 ),
                 0
             ) AS outstanding_amount,
             COUNT(fcb.charge_id) FILTER (
                 WHERE fcb.charge_id IS NOT NULL
                   AND fcb.voided_at IS NULL
                   AND fcb.outstanding_amount > 0
                   AND (
                       c.academic_session_id = $1
                       OR cf.id IS NOT NULL
                   )
             ) AS open_charge_count
         FROM student_financial_accounts sfa
         LEFT JOIN financial_charge_balances fcb
           ON fcb.student_id = sfa.student_id
         LEFT JOIN financial_charges c
           ON c.id = fcb.charge_id
         LEFT JOIN financial_carry_forwards cf
           ON cf.source_charge_id = c.id
          AND cf.to_academic_session_id = $1
          AND cf.resolved_at IS NULL
         GROUP BY sfa.student_id, sfa.status
         ORDER BY sfa.student_id`,
        [academicSessionId]
    );

    return rows.map((row) => ({
        studentId: row.student_id,
        status: row.status,
        outstandingAmount: toNumber(row.outstanding_amount),
        openChargeCount: Number(row.open_charge_count),
    }));
}

export async function getFinancialAccountSnapshot(
    studentId: string,
    academicSessionId?: string
): Promise<{
    account: {
        studentId: string;
        status: string;
        leftAt: string | null;
        resolvedAt: string | null;
    };
    charges: NormalizedCharge[];
    carryForwards: Array<{
        id: string;
        sourceChargeId: string;
        fromAcademicSessionId: string;
        toAcademicSessionId: string;
        carriedAmount: number;
        createdAt: string;
    }>;
    payments: NormalizedPayment[];
    adjustments: NormalizedAdjustment[];
    balance: number;
} | null> {
    const pool = getPool();
    const { rows: accountRows } = await pool.query<{
        student_id: string;
        status: string;
        left_at: Date | null;
        resolved_at: Date | null;
    }>(
        `SELECT student_id, status, left_at, resolved_at
         FROM student_financial_accounts
         WHERE student_id = $1`,
        [studentId]
    );

    const account = accountRows[0];
    if (!account) return null;

    const sessionPredicate = academicSessionId
        ? `AND (
               c.academic_session_id = $2
               OR cf.id IS NOT NULL
           )`
        : "";
    const carryJoin = academicSessionId
        ? `AND cf.to_academic_session_id = $2
           AND cf.resolved_at IS NULL`
        : "AND false";
    const outstandingExpression = academicSessionId
        ? `CASE
               WHEN c.academic_session_id = $2
                   THEN fcb.outstanding_amount
               ELSE LEAST(fcb.outstanding_amount, cf.carried_amount)
           END`
        : "fcb.outstanding_amount";
    const chargeParams = academicSessionId ? [studentId, academicSessionId] : [studentId];
    const { rows: chargeRows } = await pool.query(
        `SELECT
             fcb.charge_id AS id,
             fcb.student_id,
             fcb.academic_session_id,
             fcb.category,
             fcb.source_type,
             fcb.source_entity_id,
             fcb.description,
             fcb.amount,
             fcb.adjustments_total,
             fcb.allocated_total,
             ${outstandingExpression} AS outstanding_amount,
             fcb.priority,
             fcb.due_date,
             fcb.voided_at,
             fcb.created_at,
             s.name AS academic_session_name
         FROM financial_charge_balances fcb
         JOIN financial_charges c ON c.id = fcb.charge_id
         JOIN academic_sessions s ON s.id = fcb.academic_session_id
         LEFT JOIN financial_carry_forwards cf
           ON cf.source_charge_id = c.id
          ${carryJoin}
         WHERE fcb.student_id = $1
           AND fcb.voided_at IS NULL
           ${sessionPredicate}
         ORDER BY s.start_date ASC, fcb.priority ASC, fcb.created_at ASC`,
        chargeParams
    );

    const carryParams = academicSessionId ? [studentId, academicSessionId] : [studentId];
    const carryPredicate = academicSessionId
        ? "AND to_academic_session_id = $2"
        : "";
    const { rows: carryRows } = await pool.query(
        `SELECT id, source_charge_id, from_academic_session_id,
                to_academic_session_id, carried_amount, created_at
         FROM financial_carry_forwards
         WHERE student_id = $1 ${carryPredicate}
         ORDER BY created_at ASC`,
        carryParams
    );

    const { rows: paymentRows } = await pool.query<{
        id: string;
        student_id: string;
        amount: string;
        mode: PaymentMode;
        reference: string | null;
        collected_by: string;
        received_at: Date;
        charge_id: string | null;
        allocation_amount: string | null;
        category: ChargeCategory | null;
        description: string | null;
    }>(
        `SELECT
             fp.id,
             fp.student_id,
             fp.amount,
             fp.mode,
             fp.reference,
             fp.collected_by,
             fp.received_at,
             pa.charge_id,
             pa.amount AS allocation_amount,
             c.category,
             c.description
         FROM financial_payments fp
         LEFT JOIN payment_allocations pa ON pa.payment_id = fp.id
         LEFT JOIN financial_charges c ON c.id = pa.charge_id
         WHERE fp.student_id = $1
           AND fp.voided_at IS NULL
         ORDER BY fp.received_at DESC, fp.id, pa.created_at ASC`,
        [studentId]
    );

    const { rows: adjustmentRows } = await pool.query<{
        id: string;
        charge_id: string;
        type: NormalizedAdjustment["type"];
        amount: string;
        reason: string;
        approved_by: string;
        created_at: Date;
    }>(
        `SELECT lca.id, lca.charge_id, lca.type, lca.amount,
                lca.reason, lca.approved_by, lca.created_at
         FROM financial_charge_adjustments lca
         JOIN financial_charges c ON c.id = lca.charge_id
         WHERE c.student_id = $1
         ORDER BY lca.created_at DESC`,
        [studentId]
    );

    const paymentMap = new Map<string, NormalizedPayment>();
    for (const row of paymentRows) {
        let payment = paymentMap.get(row.id);
        if (!payment) {
            payment = {
                id: row.id,
                studentId: row.student_id,
                amount: toNumber(row.amount),
                mode: row.mode,
                reference: row.reference,
                collectedBy: row.collected_by,
                receivedAt: toIso(row.received_at) as string,
                allocations: [],
            };
            paymentMap.set(row.id, payment);
        }
        if (row.charge_id && row.allocation_amount && row.category) {
            payment.allocations.push({
                chargeId: row.charge_id,
                amount: toNumber(row.allocation_amount),
                category: row.category,
                description: row.description ?? "Fee charge",
            });
        }
    }

    const charges = chargeRows.map(mapCharge);
    return {
        account: {
            studentId: account.student_id,
            status: account.status,
            leftAt: toIso(account.left_at),
            resolvedAt: toIso(account.resolved_at),
        },
        charges,
        carryForwards: carryRows.map((row) => ({
            id: row.id,
            sourceChargeId: row.source_charge_id,
            fromAcademicSessionId: row.from_academic_session_id,
            toAcademicSessionId: row.to_academic_session_id,
            carriedAmount: toNumber(row.carried_amount),
            createdAt: toIso(row.created_at) as string,
        })),
        payments: Array.from(paymentMap.values()),
        adjustments: adjustmentRows.map((row) => ({
            id: row.id,
            chargeId: row.charge_id,
            type: row.type,
            amount: toNumber(row.amount),
            reason: row.reason,
            approvedBy: row.approved_by,
            createdAt: toIso(row.created_at) as string,
        })),
        balance: charges.reduce((sum, charge) => sum + charge.outstandingAmount, 0),
    };
}

export async function getNormalizedPayment(paymentId: string): Promise<NormalizedPayment | null> {
    const { rows } = await getPool().query<{
        id: string;
        student_id: string;
        amount: string;
        mode: PaymentMode;
        reference: string | null;
        collected_by: string;
        received_at: Date;
        charge_id: string | null;
        allocation_amount: string | null;
        category: ChargeCategory | null;
        description: string | null;
    }>(
        `SELECT fp.id, fp.student_id, fp.amount, fp.mode, fp.reference,
                fp.collected_by, fp.received_at, pa.charge_id,
                pa.amount AS allocation_amount, c.category, c.description
         FROM financial_payments fp
         LEFT JOIN payment_allocations pa ON pa.payment_id = fp.id
         LEFT JOIN financial_charges c ON c.id = pa.charge_id
         WHERE fp.id = $1 AND fp.voided_at IS NULL
         ORDER BY pa.created_at ASC`,
        [paymentId]
    );
    const first = rows[0];
    if (!first) return null;
    const payment: NormalizedPayment = {
        id: first.id,
        studentId: first.student_id,
        amount: toNumber(first.amount),
        mode: first.mode,
        reference: first.reference,
        collectedBy: first.collected_by,
        receivedAt: toIso(first.received_at) as string,
        allocations: [],
    };
    for (const row of rows) {
        if (row.charge_id && row.allocation_amount && row.category) {
            payment.allocations.push({
                chargeId: row.charge_id,
                amount: toNumber(row.allocation_amount),
                category: row.category,
                description: row.description ?? "Fee charge",
            });
        }
    }
    return payment;
}

export async function addNormalizedAdjustment(input: {
    chargeId: string;
    type: NormalizedAdjustment["type"];
    amount: number;
    reason: string;
    approvedBy: string;
    performedBy: string;
}): Promise<NormalizedAdjustment> {
    if (!Number.isFinite(input.amount) || input.amount === 0) {
        throw new UnprocessableError("Adjustment amount must be a non-zero finite number");
    }

    const result = await withTransaction(async (client) => {
        const { rows: chargeRows } = await client.query<{
            id: string;
            academic_session_name: string;
            is_closed: boolean;
        }>(
            `SELECT c.id, s.name AS academic_session_name, s.is_closed
             FROM financial_charges c
             JOIN academic_sessions s ON s.id = c.academic_session_id
             WHERE c.id = $1
             FOR UPDATE OF c`,
            [input.chargeId]
        );
        const charge = chargeRows[0];
        if (!charge) throw new NotFoundError("Financial charge", input.chargeId);
        if (charge.is_closed) {
            throw new UnprocessableError(
                `Academic year '${charge.academic_session_name}' is closed. Adjustments cannot be added.`
            );
        }

        const isNegativeType = ["DISCOUNT", "CONCESSION", "WAIVER"].includes(input.type);
        if ((isNegativeType && input.amount >= 0) || (!isNegativeType && input.amount <= 0)) {
            throw new UnprocessableError("Adjustment amount sign does not match its type");
        }

        const { rows } = await client.query<{
            id: string;
            charge_id: string;
            type: NormalizedAdjustment["type"];
            amount: string;
            reason: string;
            approved_by: string;
            created_at: Date;
        }>(
            `INSERT INTO financial_charge_adjustments
                (charge_id, type, amount, reason, approved_by)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, charge_id, type, amount, reason, approved_by, created_at`,
            [input.chargeId, input.type, input.amount, input.reason.trim(), input.approvedBy.trim()]
        );
        return rows[0];
    });

    await logFinancialEvent(
        "ADJUSTMENT_ADDED",
        "FINANCIAL_CHARGE_ADJUSTMENT",
        result.id,
        input.performedBy,
        { chargeId: input.chargeId, type: input.type, amount: input.amount }
    );

    return {
        id: result.id,
        chargeId: result.charge_id,
        type: result.type,
        amount: toNumber(result.amount),
        reason: result.reason,
        approvedBy: result.approved_by,
        createdAt: toIso(result.created_at) as string,
    };
}

export async function addNormalizedAdjustmentAcrossCharges(input: {
    studentId: string;
    academicSessionId: string;
    category?: ChargeCategory;
    type: NormalizedAdjustment["type"];
    amount: number;
    reason: string;
    approvedBy: string;
    performedBy: string;
}): Promise<NormalizedAdjustment[]> {
    if (!Number.isFinite(input.amount) || input.amount === 0) {
        throw new UnprocessableError("Adjustment amount must be a non-zero finite number");
    }
    const negativeType = ["DISCOUNT", "CONCESSION", "WAIVER"].includes(input.type);
    if ((negativeType && input.amount >= 0) || (!negativeType && input.amount <= 0)) {
        throw new UnprocessableError("Adjustment amount sign does not match its type");
    }

    const results = await withTransaction(async (client) => {
        const categoryPredicate = input.category ? "AND c.category = $3" : "";
        const params = input.category
            ? [input.studentId, input.academicSessionId, input.category]
            : [input.studentId, input.academicSessionId];
        const { rows: chargeRows } = await client.query<{ id: string; amount: string }>(
            `SELECT c.id, c.amount
             FROM financial_charges c
             JOIN academic_sessions s ON s.id = c.academic_session_id
             WHERE c.student_id = $1
               AND c.academic_session_id = $2
               AND c.voided_at IS NULL
               AND s.is_closed = false
               ${categoryPredicate}
             ORDER BY c.priority ASC, c.created_at ASC, c.id ASC
             FOR UPDATE`,
            params
        );
        if (!chargeRows.length) throw new NotFoundError("Adjustment charges");
        const baseTotal = chargeRows.reduce((sum, row) => sum + toNumber(row.amount), 0);
        if (negativeType && Math.abs(input.amount) > baseTotal + 0.005) {
            throw new UnprocessableError(`Adjustment cannot exceed the selected charge total of ${baseTotal.toFixed(2)}`);
        }

        let remaining = Math.abs(input.amount);
        const inserted: NormalizedAdjustment[] = [];
        for (let index = 0; index < chargeRows.length && remaining > 0.005; index += 1) {
            const charge = chargeRows[index];
            const proportional = index === chargeRows.length - 1
                ? remaining
                : Math.min(remaining, Math.round((Math.abs(input.amount) * toNumber(charge.amount) / baseTotal) * 100) / 100);
            if (proportional <= 0) continue;
            const signedAmount = negativeType ? -proportional : proportional;
            const { rows } = await client.query<{
                id: string; charge_id: string; type: NormalizedAdjustment["type"];
                amount: string; reason: string; approved_by: string; created_at: Date;
            }>(
                `INSERT INTO financial_charge_adjustments
                    (charge_id, type, amount, reason, approved_by)
                 VALUES ($1,$2,$3,$4,$5)
                 RETURNING id, charge_id, type, amount, reason, approved_by, created_at`,
                [charge.id, input.type, signedAmount, input.reason.trim(), input.approvedBy.trim()]
            );
            const row = rows[0];
            inserted.push({
                id: row.id, chargeId: row.charge_id, type: row.type,
                amount: toNumber(row.amount), reason: row.reason,
                approvedBy: row.approved_by, createdAt: toIso(row.created_at) as string,
            });
            remaining -= proportional;
        }
        return inserted;
    });

    for (const adjustment of results) {
        await logFinancialEvent(
            "ADJUSTMENT_ADDED",
            "FINANCIAL_CHARGE_ADJUSTMENT",
            adjustment.id,
            input.performedBy,
            { studentId: input.studentId, academicSessionId: input.academicSessionId, chargeId: adjustment.chargeId, type: input.type, amount: adjustment.amount, category: input.category ?? "ALL" }
        );
    }
    return results;
}

export async function recordNormalizedPayment(input: {
    studentId: string;
    academicSessionId: string;
    amount: number;
    mode: PaymentMode;
    collectedBy: string;
    performedBy: string;
    reference?: string;
    purpose?: ChargeCategory;
}): Promise<NormalizedPayment> {
    assertPositiveAmount(input.amount);

    const result = await withTransaction(async (client) => {
        // Every payment for a student locks the same account row. This prevents
        // two collectors from allocating money against the same balance at once.
        const { rows: accountRows } = await client.query(
            `SELECT student_id
             FROM student_financial_accounts
             WHERE student_id = $1
             FOR UPDATE`,
            [input.studentId]
        );
        if (accountRows.length === 0) {
            throw new NotFoundError("Student financial account", input.studentId);
        }

        const { rows: sessionRows } = await client.query(
            `SELECT id FROM academic_sessions WHERE id = $1`,
            [input.academicSessionId]
        );
        if (sessionRows.length === 0) {
            throw new NotFoundError("Academic session", input.academicSessionId);
        }

        const purposePredicate = input.purpose ? "AND fcb.category = $3" : "";
        const params = input.purpose
            ? [input.studentId, input.academicSessionId, input.purpose]
            : [input.studentId, input.academicSessionId];

        const { rows: chargeRows } = await client.query<{
            charge_id: string;
            category: ChargeCategory;
            priority: number;
            created_at: Date;
            start_date: string;
            outstanding_amount: string;
            carried_amount: string | null;
            eligible_amount: string;
            description: string;
        }>(
            `SELECT
                fcb.charge_id,
                fcb.category,
                fcb.priority,
                fcb.created_at,
                s.start_date,
                fcb.outstanding_amount,
                cf.carried_amount,
                c.description,
                CASE
                    WHEN c.academic_session_id = $2
                        THEN fcb.outstanding_amount
                    ELSE LEAST(fcb.outstanding_amount, cf.carried_amount)
                END AS eligible_amount
             FROM financial_charge_balances fcb
             JOIN financial_charges c ON c.id = fcb.charge_id
             JOIN academic_sessions s ON s.id = c.academic_session_id
             LEFT JOIN financial_carry_forwards cf
               ON cf.source_charge_id = c.id
              AND cf.to_academic_session_id = $2
              AND cf.resolved_at IS NULL
             WHERE fcb.student_id = $1
               AND fcb.voided_at IS NULL
               AND fcb.outstanding_amount > 0
               AND (
                   c.academic_session_id = $2
                   OR cf.id IS NOT NULL
               )
               ${purposePredicate}
             ORDER BY fcb.priority ASC, s.start_date ASC, fcb.created_at ASC,
                      fcb.charge_id ASC`,
            params
        );

        const eligible = chargeRows
            .map((row) => ({ ...row, eligible: toNumber(row.eligible_amount) }))
            .filter((row) => row.eligible > 0);
        const eligibleTotal = eligible.reduce((sum, row) => sum + row.eligible, 0);

        if (eligible.length === 0) {
            throw new UnprocessableError("This student has no outstanding eligible charges for the selected academic year");
        }
        if (input.amount > eligibleTotal + 0.005) {
            throw new UnprocessableError(
                `Payment exceeds the eligible outstanding balance of ${eligibleTotal.toFixed(2)}`
            );
        }

        const { rows: paymentRows } = await client.query<{
            id: string;
            student_id: string;
            amount: string;
            mode: PaymentMode;
            reference: string | null;
            collected_by: string;
            received_at: Date;
        }>(
            `INSERT INTO financial_payments
                (student_id, amount, mode, reference, collected_by)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, student_id, amount, mode, reference, collected_by, received_at`,
            [
                input.studentId,
                input.amount,
                input.mode,
                input.reference ?? null,
                input.collectedBy,
            ]
        );
        const payment = paymentRows[0];

        let remaining = input.amount;
        const allocations: NormalizedPayment["allocations"] = [];
        for (const row of eligible) {
            if (remaining <= 0.005) break;
            const allocationAmount = Math.min(remaining, row.eligible);
            await client.query(
                `INSERT INTO payment_allocations
                    (payment_id, charge_id, amount, allocated_by)
                 VALUES ($1, $2, $3, $4)`,
                [payment.id, row.charge_id, allocationAmount, input.performedBy]
            );
            allocations.push({
                chargeId: row.charge_id,
                amount: allocationAmount,
                category: row.category,
                description: row.description,
            });
            remaining -= allocationAmount;
        }

        return { payment, allocations };
    });

    await logFinancialEvent(
        "NORMALIZED_PAYMENT_RECORDED",
        "FINANCIAL_PAYMENT",
        result.payment.id,
        input.performedBy,
        {
            studentId: input.studentId,
            academicSessionId: input.academicSessionId,
            amount: input.amount,
            allocations: result.allocations,
        }
    );

    return {
        id: result.payment.id,
        studentId: result.payment.student_id,
        amount: toNumber(result.payment.amount),
        mode: result.payment.mode,
        reference: result.payment.reference,
        collectedBy: result.payment.collected_by,
        receivedAt: result.payment.received_at.toISOString(),
        allocations: result.allocations,
    };
}

export async function closeNormalizedAcademicSession(input: {
    academicSessionId: string;
    activeStudentIds: Set<string>;
    performedBy: string;
}): Promise<{
    academicSessionId: string;
    nextAcademicSessionId: string | null;
    carryForwardCount: number;
    leftWithDueCount: number;
}> {
    const result = await withTransaction(async (client) => {
        const { rows: sessionRows } = await client.query<{
            id: string;
            name: string;
            start_date: string;
            is_closed: boolean;
        }>(
            `SELECT id, name, start_date, is_closed
             FROM academic_sessions
             WHERE id = $1
             FOR UPDATE`,
            [input.academicSessionId]
        );

        const session = sessionRows[0];
        if (!session) {
            throw new NotFoundError("Academic session", input.academicSessionId);
        }
        if (session.is_closed) {
            throw new ConflictError(`Academic year '${session.name}' is already closed`);
        }

        const { rows: nextRows } = await client.query<{ id: string }>(
            `SELECT id
             FROM academic_sessions
             WHERE start_date > $1
             ORDER BY start_date ASC
             LIMIT 1`,
            [session.start_date]
        );
        const nextAcademicSessionId = nextRows[0]?.id ?? null;

        const { rows: openCharges } = await client.query<{
            charge_id: string;
            student_id: string;
            outstanding_amount: string;
        }>(
            `SELECT charge_id, student_id, outstanding_amount
             FROM financial_charge_balances
             WHERE academic_session_id = $1
               AND voided_at IS NULL
               AND outstanding_amount > 0
             ORDER BY student_id, charge_id`,
            [input.academicSessionId]
        );

        let carryForwardCount = 0;
        const leaverIds = new Set<string>();

        for (const charge of openCharges) {
            if (!input.activeStudentIds.has(charge.student_id)) {
                leaverIds.add(charge.student_id);
                continue;
            }

            if (!nextAcademicSessionId) continue;

            const { rowCount } = await client.query(
                `INSERT INTO financial_carry_forwards
                    (source_charge_id, student_id, from_academic_session_id,
                     to_academic_session_id, carried_amount, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (source_charge_id, to_academic_session_id)
                 DO NOTHING`,
                [
                    charge.charge_id,
                    charge.student_id,
                    input.academicSessionId,
                    nextAcademicSessionId,
                    charge.outstanding_amount,
                    input.performedBy,
                ]
            );
            carryForwardCount += rowCount ?? 0;
        }

        for (const studentId of leaverIds) {
            await client.query(
                `UPDATE student_financial_accounts
                 SET status = 'LEFT_WITH_DUE',
                     left_at = COALESCE(left_at, now()),
                     updated_at = now()
                 WHERE student_id = $1`,
                [studentId]
            );
        }

        await client.query(
            `UPDATE academic_sessions
             SET is_closed = TRUE,
                 closed_at = NOW()
             WHERE id = $1`,
            [input.academicSessionId]
        );

        return {
            academicSessionId: input.academicSessionId,
            nextAcademicSessionId,
            carryForwardCount,
            leftWithDueCount: leaverIds.size,
        };
    });

    await logFinancialEvent(
        "ACADEMIC_YEAR_CLOSED",
        "ACADEMIC_SESSION",
        input.academicSessionId,
        input.performedBy,
        {
            nextAcademicSessionId: result.nextAcademicSessionId,
            carryForwardCount: result.carryForwardCount,
            leftWithDueCount: result.leftWithDueCount,
        }
    );

    return result;
}

function mapCharge(row: {
    id: string;
    student_id: string;
    academic_session_id: string;
    academic_session_name: string;
    category: ChargeCategory;
    source_type: ChargeSourceType;
    source_entity_id: string | null;
    description: string;
    amount: string | number;
    adjustments_total: string | number;
    allocated_total: string | number;
    outstanding_amount: string | number;
    priority: number;
    due_date: string | null;
    voided_at: Date | string | null;
    created_at: Date | string;
}): NormalizedCharge {
    return {
        id: row.id,
        studentId: row.student_id,
        academicSessionId: row.academic_session_id,
        academicSessionName: row.academic_session_name,
        category: row.category,
        sourceType: row.source_type,
        sourceEntityId: row.source_entity_id,
        description: row.description,
        amount: toNumber(row.amount),
        adjustmentsTotal: toNumber(row.adjustments_total),
        allocatedTotal: toNumber(row.allocated_total),
        outstandingAmount: toNumber(row.outstanding_amount),
        priority: row.priority,
        dueDate: row.due_date,
        voidedAt: toIso(row.voided_at),
        createdAt: toIso(row.created_at) as string,
    };
}
