import { Router, Request, Response } from "express";
import { isUUID } from "../../shared/validators";
import { ValidationError, toErrorResponse } from "../../shared/error";
import { getClassNameMap, getStudentBasicInfoMap } from "../../shared/identity-lookup";
import {
    getNormalizedIncome,
    getNormalizedMonthlyCollections,
    getNormalizedPendingFees,
    getNormalizedSummary,
    getNormalizedExpenses,
    getNormalizedStudentBalances,
} from "../services/normalizedReports.service";

const router = Router();

function sessionId(req: Request): string {
    const value = req.query.academicSessionId;
    if (typeof value !== "string" || !isUUID(value)) {
        throw new ValidationError("'academicSessionId' must be a valid UUID");
    }
    return value;
}

router.get("/summary", async (req, res) => {
    try {
        const result = await getNormalizedSummary(sessionId(req));
        if (!result) return res.status(404).json({ error: "Academic session not found" });
        res.json(result);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

router.get("/pending", async (req, res) => {
    try {
        const rows = await getNormalizedPendingFees(sessionId(req));
        const studentMap = await getStudentBasicInfoMap(rows.map((row) => row.student_id));
        res.json(rows.map((row) => {
            const student = studentMap.get(row.student_id);
            return {
                ...row,
                student_name: student ? `${student.firstName} ${student.lastName}` : "Unknown",
                class_id: student?.classId ?? null,
            };
        }));
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

router.get("/class-summary", async (req, res) => {
    try {
        const rows = await getNormalizedStudentBalances(sessionId(req));
        const studentMap = await getStudentBasicInfoMap(rows.map((row) => row.student_id));
        const grouped = new Map<string, {
            classId: string;
            students: number;
            totalFee: number;
            collected: number;
            pending: number;
        }>();
        for (const row of rows) {
            const classId = studentMap.get(row.student_id)?.classId ?? "UNKNOWN";
            const existing = grouped.get(classId) ?? {
                classId, students: 0, totalFee: 0, collected: 0, pending: 0,
            };
            existing.students += 1;
            existing.totalFee += row.total_fee;
            existing.collected += row.paid_total;
            existing.pending += row.pending;
            grouped.set(classId, existing);
        }
        const classNames = await getClassNameMap(
            Array.from(grouped.keys()).filter((id) => id !== "UNKNOWN")
        );
        res.json(Array.from(grouped.values()).map((row) => ({
            ...row,
            className: classNames.get(row.classId) ?? "Unknown Class",
        })));
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

router.get("/income", async (req, res) => {
    try {
        const year = sessionId(req);
        const fromDate = typeof req.query.fromDate === "string" ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === "string" ? req.query.toDate : undefined;
        const payments = await getNormalizedIncome(year, fromDate, toDate);
        const studentMap = await getStudentBasicInfoMap(payments.map((payment) => payment.student_id));
        res.json({
            totalCollected: payments.reduce((sum, payment) => sum + payment.amount, 0),
            paymentCount: payments.length,
            payments: payments.map((payment) => ({
                ...payment,
                studentName: studentMap.has(payment.student_id)
                    ? `${studentMap.get(payment.student_id)!.firstName} ${studentMap.get(payment.student_id)!.lastName}`
                    : "Unknown",
            })),
        });
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

router.get("/monthly-collections", async (req, res) => {
    try {
        res.json(await getNormalizedMonthlyCollections(sessionId(req)));
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

router.get("/expenses", async (req, res) => {
    try {
        const academicSessionId = sessionId(req);
        const result = await getNormalizedExpenses(
            academicSessionId,
            typeof req.query.fromDate === "string" ? req.query.fromDate : undefined,
            typeof req.query.toDate === "string" ? req.query.toDate : undefined,
        );
        if (!result) return res.status(404).json({ error: "Academic session not found" });
        res.json(result);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

router.get("/combined", async (req, res) => {
    try {
        const academicSessionId = sessionId(req);
        const fromDate = typeof req.query.fromDate === "string" ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === "string" ? req.query.toDate : undefined;
        const [income, expenses] = await Promise.all([
            getNormalizedIncome(academicSessionId, fromDate, toDate),
            getNormalizedExpenses(academicSessionId, fromDate, toDate),
        ]);
        if (!expenses) return res.status(404).json({ error: "Academic session not found" });
        const studentMap = await getStudentBasicInfoMap(income.map((payment) => payment.student_id));
        const incomes = income.map((payment) => ({
            ...payment,
            studentName: studentMap.has(payment.student_id)
                ? `${studentMap.get(payment.student_id)!.firstName} ${studentMap.get(payment.student_id)!.lastName}`
                : "Unknown",
        }));
        const incomeTotal = incomes.reduce((sum, payment) => sum + payment.amount, 0);
        return res.json({
            incomeTotal,
            expenseTotal: expenses.totalExpenses,
            netBalance: incomeTotal - expenses.totalExpenses,
            incomes,
            expenses: expenses.expenses,
        });
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

router.get("/year-end", async (req, res) => {
    try {
        const academicSessionId = sessionId(req);
        const [income, expenseResult] = await Promise.all([
            getNormalizedIncome(academicSessionId),
            getNormalizedExpenses(academicSessionId),
        ]);
        if (!expenseResult) return res.status(404).json({ error: "Academic session not found" });

        const months = new Map<string, { income: number; expense: number }>();
        for (const payment of income) {
            const key = new Date(payment.received_at).toISOString().slice(0, 7);
            const row = months.get(key) ?? { income: 0, expense: 0 };
            row.income += payment.amount;
            months.set(key, row);
        }
        for (const expense of expenseResult.expenses) {
            const key = new Date(expense.expense_date).toISOString().slice(0, 7);
            const row = months.get(key) ?? { income: 0, expense: 0 };
            row.expense += Number(expense.amount ?? 0);
            months.set(key, row);
        }

        const monthlySnapshot = Array.from(months.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, row]) => ({
                month: new Date(`${key}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long" }),
                income: row.income,
                expense: row.expense,
                net: row.income - row.expense,
            }));
        const totalIncome = income.reduce((sum, payment) => sum + payment.amount, 0);
        const totalExpense = expenseResult.totalExpenses;
        res.json({ totalIncome, totalExpense, netResult: totalIncome - totalExpense, monthlySnapshot });
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

export default router;
