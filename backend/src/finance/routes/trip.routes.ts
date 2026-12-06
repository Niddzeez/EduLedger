import { Router, Request, Response } from "express";
import { requireRole } from "../../auth/middleware/requireRole";
import { toErrorResponse, ValidationError } from "../../shared/error";
import { isMongoId, isUUID } from "../../shared/validators";
import { createTrip, cancelTripRegistration, listTripRegistrations, listTrips, registerStudentForTrip } from "../services/trip.service";

const router = Router();
const STATUSES = ["DRAFT", "OPEN", "CLOSED", "CANCELLED"] as const;

function uuid(value: unknown, field: string) {
    if (typeof value !== "string" || !isUUID(value)) throw new ValidationError(`'${field}' must be a valid UUID`);
    return value;
}

router.get("/", async (req: Request, res: Response) => {
    try {
        const sessionId = req.query.academicSessionId === undefined ? undefined : uuid(req.query.academicSessionId, "academicSessionId");
        res.json(await listTrips(sessionId));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const { academicSessionId, name, description, tripDate, fee, registrationDeadline, status = "DRAFT" } = req.body;
        uuid(academicSessionId, "academicSessionId");
        if (typeof name !== "string" || !name.trim()) throw new ValidationError("name is required");
        if (!STATUSES.includes(status)) throw new ValidationError("Invalid trip status");
        const amount = Number(fee);
        if (!Number.isFinite(amount) || amount < 0) throw new ValidationError("fee must be a non-negative number");
        res.status(201).json(await createTrip({ academicSessionId, name, description, tripDate, fee: amount, registrationDeadline, status, createdBy: req.user?.userId ?? "UNKNOWN_USER" }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.get("/:id/registrations", async (req: Request, res: Response) => {
    try { res.json(await listTripRegistrations(uuid(req.params.id, "id"))); }
    catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/:id/registrations", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const studentId = req.body.studentId;
        if (typeof studentId !== "string" || !isMongoId(studentId)) throw new ValidationError("'studentId' must be a valid MongoDB ObjectId");
        res.status(201).json(await registerStudentForTrip({ tripId: uuid(req.params.id, "id"), studentId, createdBy: req.user?.userId ?? "UNKNOWN_USER" }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/registrations/:id/cancel", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try { res.json(await cancelTripRegistration({ registrationId: uuid(req.params.id, "id"), approvedBy: req.user?.userId ?? "UNKNOWN_USER" })); }
    catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

export default router;
