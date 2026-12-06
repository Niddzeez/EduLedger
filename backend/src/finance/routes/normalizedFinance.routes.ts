import { Router, Request, Response } from "express";
import { requireRole } from "../../auth/middleware/requireRole";
import {
    toErrorResponse,
    ValidationError,
} from "../../shared/error";
import {
    isMongoId,
    isUUID,
    validateAdjustmentType,
    validatePaymentMode,
} from "../../shared/validators";
import {
    addNormalizedAdjustment,
    addNormalizedAdjustmentAcrossCharges,
    createNormalizedCharge,
    DEFAULT_CHARGE_PRIORITY,
    getFinancialAccountSummaries,
    getFinancialAccountSnapshot,
    getNormalizedPayment,
    provisionFinancialAccount,
    recordNormalizedPayment,
    type ChargeCategory,
    type ChargeSourceType,
} from "../services/normalizedFinance.service";

const router = Router();

const CATEGORIES: ChargeCategory[] = ["TUITION", "STATIONERY", "UNIFORM", "TRIP", "OTHER"];
const SOURCE_TYPES: ChargeSourceType[] = [
    "FEE_STRUCTURE",
    "MANUAL",
    "SUPPLY_ORDER_ITEM",
    "TRIP_REGISTRATION",
];

// GET /api/financial-accounts/receipts/:paymentId
router.get("/receipts/:paymentId", async (req: Request, res: Response) => {
    try {
        const paymentId = String(req.params.paymentId);
        if (!isUUID(paymentId)) {
            throw new ValidationError("'paymentId' must be a valid UUID");
        }
        const payment = await getNormalizedPayment(paymentId);
        if (!payment) {
            res.status(404).json({ error: "Payment not found" });
            return;
        }
        res.json(payment);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

function validateCategory(value: unknown): ChargeCategory {
    if (typeof value !== "string" || !CATEGORIES.includes(value as ChargeCategory)) {
        throw new ValidationError(`'category' must be one of: ${CATEGORIES.join(", ")}`);
    }
    return value as ChargeCategory;
}

function validateSourceType(value: unknown): ChargeSourceType {
    if (typeof value !== "string" || !SOURCE_TYPES.includes(value as ChargeSourceType)) {
        throw new ValidationError(`'sourceType' must be one of: ${SOURCE_TYPES.join(", ")}`);
    }
    return value as ChargeSourceType;
}

function validateStudentId(value: unknown): string {
    if (typeof value !== "string" || !isMongoId(value)) {
        throw new ValidationError("'studentId' must be a valid MongoDB ObjectId");
    }
    return value;
}

function validateAmount(value: unknown): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new ValidationError("'amount' must be a positive number");
    }
    return value;
}

// GET /api/financial-accounts?academicSessionId=<uuid>
router.get("/", async (req: Request, res: Response) => {
    try {
        const sessionId = req.query.academicSessionId;
        if (typeof sessionId !== "string" || !isUUID(sessionId)) {
            throw new ValidationError("'academicSessionId' must be a valid UUID");
        }
        res.json(await getFinancialAccountSummaries(sessionId));
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// GET /api/financial-accounts/:studentId/receipts
// Normalized receipt history for the collection desk and student account screens.
router.get("/:studentId/receipts", async (req: Request, res: Response) => {
    try {
        const studentId = validateStudentId(req.params.studentId);
        const snapshot = await getFinancialAccountSnapshot(studentId);
        if (!snapshot) {
            res.status(404).json({ error: "Student financial account not found" });
            return;
        }
        res.json(snapshot.payments);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// GET /api/financial-accounts/:studentId
router.get("/:studentId", async (req: Request, res: Response) => {
    try {
        const studentId = validateStudentId(req.params.studentId);
        const sessionId = req.query.academicSessionId;
        if (sessionId !== undefined &&
            (typeof sessionId !== "string" || !isUUID(sessionId))) {
            throw new ValidationError("'academicSessionId' must be a valid UUID");
        }

        const snapshot = await getFinancialAccountSnapshot(
            studentId,
            typeof sessionId === "string" ? sessionId : undefined
        );
        if (!snapshot) {
            res.status(404).json({ error: "Student financial account not found" });
            return;
        }
        res.json(snapshot);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/financial-accounts/:studentId
router.post("/:studentId", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const studentId = validateStudentId(req.params.studentId);
        const account = await provisionFinancialAccount(studentId);
        res.status(201).json(account);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/financial-accounts/:studentId/charges
router.post("/:studentId/charges", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const studentId = validateStudentId(req.params.studentId);
        const {
            academicSessionId,
            category,
            sourceType,
            sourceEntityId,
            description,
            amount,
            priority,
            dueDate,
        } = req.body;

        if (typeof academicSessionId !== "string" || !isUUID(academicSessionId)) {
            throw new ValidationError("'academicSessionId' must be a valid UUID");
        }
        const validatedCategory = validateCategory(category);
        const validatedSourceType = validateSourceType(sourceType);
        const validatedAmount = validateAmount(amount);
        if (typeof description !== "string" || !description.trim()) {
            throw new ValidationError("'description' is required");
        }
        if (priority !== undefined &&
            (typeof priority !== "number" || !Number.isInteger(priority) || priority <= 0)) {
            throw new ValidationError("'priority' must be a positive integer");
        }
        if (sourceEntityId !== undefined &&
            (typeof sourceEntityId !== "string" || !isUUID(sourceEntityId))) {
            throw new ValidationError("'sourceEntityId' must be a valid UUID when supplied");
        }
        if (dueDate !== undefined &&
            (typeof dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate))) {
            throw new ValidationError("'dueDate' must use YYYY-MM-DD format");
        }

        const charge = await createNormalizedCharge({
            studentId,
            academicSessionId,
            category: validatedCategory,
            sourceType: validatedSourceType,
            sourceEntityId,
            description,
            amount: validatedAmount,
            priority: priority ?? DEFAULT_CHARGE_PRIORITY[validatedCategory],
            dueDate,
            createdBy: req.user?.userId ?? "UNKNOWN_USER",
        });
        res.status(201).json(charge);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/financial-accounts/:studentId/payments
router.post("/:studentId/payments", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const studentId = validateStudentId(req.params.studentId);
        const {
            academicSessionId,
            amount,
            mode,
            collectedBy,
            reference,
            purpose,
        } = req.body;

        if (typeof academicSessionId !== "string" || !isUUID(academicSessionId)) {
            throw new ValidationError("'academicSessionId' must be a valid UUID");
        }
        const validatedAmount = validateAmount(amount);
        const validatedMode = validatePaymentMode(mode);
        if (typeof collectedBy !== "string" || !collectedBy.trim()) {
            throw new ValidationError("'collectedBy' is required");
        }
        if (purpose !== undefined) validateCategory(purpose);
        if (reference !== undefined && typeof reference !== "string") {
            throw new ValidationError("'reference' must be a string when supplied");
        }

        const payment = await recordNormalizedPayment({
            studentId,
            academicSessionId,
            amount: validatedAmount,
            mode: validatedMode,
            collectedBy: collectedBy.trim(),
            performedBy: req.user?.userId ?? "UNKNOWN_USER",
            reference: typeof reference === "string" && reference.trim()
                ? reference.trim()
                : undefined,
            purpose: purpose as ChargeCategory | undefined,
        });
        res.status(201).json(payment);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/financial-accounts/:studentId/adjustments
// Distributes a fixed adjustment across the selected category (tuition by default).
router.post("/:studentId/adjustments", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const studentId = validateStudentId(req.params.studentId);
        const { academicSessionId, category, type, amount, reason, approvedBy } = req.body;
        if (typeof academicSessionId !== "string" || !isUUID(academicSessionId)) {
            throw new ValidationError("'academicSessionId' must be a valid UUID");
        }
        const validatedType = validateAdjustmentType(type);
        if (typeof amount !== "number" || !Number.isFinite(amount) || amount === 0) {
            throw new ValidationError("'amount' must be a non-zero number");
        }
        if (category !== undefined) validateCategory(category);
        if (typeof reason !== "string" || !reason.trim()) throw new ValidationError("'reason' is required");
        if (typeof approvedBy !== "string" || !approvedBy.trim()) throw new ValidationError("'approvedBy' is required");

        const adjustments = await addNormalizedAdjustmentAcrossCharges({
            studentId,
            academicSessionId,
            category: category as ChargeCategory | undefined,
            type: validatedType,
            amount,
            reason,
            approvedBy,
            performedBy: req.user?.userId ?? "UNKNOWN_USER",
        });
        res.status(201).json(adjustments);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/financial-accounts/:studentId/charges/:chargeId/adjustments
router.post("/:studentId/charges/:chargeId/adjustments", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        validateStudentId(req.params.studentId);
        const chargeId = String(req.params.chargeId);
        if (!isUUID(chargeId)) {
            throw new ValidationError("'chargeId' must be a valid UUID");
        }
        const { type, amount, reason, approvedBy } = req.body;
        const validatedType = validateAdjustmentType(type);
        if (typeof amount !== "number" || !Number.isFinite(amount) || amount === 0) {
            throw new ValidationError("'amount' must be a non-zero number");
        }
        if (typeof reason !== "string" || !reason.trim()) {
            throw new ValidationError("'reason' is required");
        }
        if (typeof approvedBy !== "string" || !approvedBy.trim()) {
            throw new ValidationError("'approvedBy' is required");
        }

        const adjustment = await addNormalizedAdjustment({
            chargeId,
            type: validatedType,
            amount,
            reason,
            approvedBy,
            performedBy: req.user?.userId ?? "UNKNOWN_USER",
        });
        res.status(201).json(adjustment);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

export default router;
