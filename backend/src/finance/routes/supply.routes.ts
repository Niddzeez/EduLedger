import { Router, Request, Response } from "express";
import { requireRole } from "../../auth/middleware/requireRole";
import { toErrorResponse, ValidationError } from "../../shared/error";
import { isMongoId, isUUID } from "../../shared/validators";
import {
    createSupplyCatalogItem,
    exchangeSupplyItem,
    issueSupplyOrder,
    listSupplyCatalog,
    listSupplyOrders,
    returnSupplyItems,
    type SupplyItemType,
} from "../services/supply.service";
import { getPool } from "../../config/postgres";

const router = Router();
const ITEM_TYPES: SupplyItemType[] = ["STATIONERY", "UNIFORM"];

function uuid(value: unknown, field: string): string {
    if (typeof value !== "string" || !isUUID(value)) throw new ValidationError(`'${field}' must be a valid UUID`);
    return value;
}

function positiveNumber(value: unknown, field: string): number {
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number < 0) throw new ValidationError(`'${field}' must be a non-negative number`);
    return number;
}

router.get("/catalog", async (req: Request, res: Response) => {
    try {
        const academicSessionId = uuid(req.query.academicSessionId, "academicSessionId");
        const itemType = req.query.itemType;
        if (itemType !== undefined && (typeof itemType !== "string" || !ITEM_TYPES.includes(itemType as SupplyItemType))) throw new ValidationError("'itemType' must be STATIONERY or UNIFORM");
        res.json(await listSupplyCatalog({ academicSessionId, classId: typeof req.query.classId === "string" ? req.query.classId : undefined, itemType: itemType as SupplyItemType | undefined }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/catalog", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const { academicSessionId, classId, itemType, code, name, partName, size, unitPrice, openingQuantity } = req.body;
        if (!uuid(academicSessionId, "academicSessionId") || typeof classId !== "string" || !classId.trim() || typeof code !== "string" || !code.trim() || typeof name !== "string" || !name.trim()) throw new ValidationError("academicSessionId, classId, code and name are required");
        if (!ITEM_TYPES.includes(itemType)) throw new ValidationError("itemType must be STATIONERY or UNIFORM");
        res.status(201).json(await createSupplyCatalogItem({ academicSessionId, classId: classId.trim(), itemType, code, name, partName, size, unitPrice: positiveNumber(unitPrice, "unitPrice"), openingQuantity: Math.floor(positiveNumber(openingQuantity, "openingQuantity")), createdBy: req.user?.userId ?? "UNKNOWN_USER" }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/catalog/:id/stock", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const catalogItemId = uuid(req.params.id, "id");
        const quantity = Math.floor(positiveNumber(req.body.quantity, "quantity"));
        if (quantity <= 0) throw new ValidationError("quantity must be greater than zero");
        const { rows } = await getPool().query(`INSERT INTO supply_inventory_movements (catalog_item_id, movement_type, quantity_delta, reason, performed_by) VALUES ($1,'RECEIPT',$2,$3,$4) RETURNING *`, [catalogItemId, quantity, String(req.body.reason ?? "Stock received"), req.user?.userId ?? "UNKNOWN_USER"]);
        res.status(201).json(rows[0]);
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.get("/orders", async (req: Request, res: Response) => {
    try {
        const studentId = typeof req.query.studentId === "string" ? req.query.studentId : undefined;
        if (studentId && !isMongoId(studentId)) throw new ValidationError("'studentId' must be a valid MongoDB ObjectId");
        const academicSessionId = req.query.academicSessionId === undefined ? undefined : uuid(req.query.academicSessionId, "academicSessionId");
        res.json(await listSupplyOrders({ academicSessionId, studentId }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/orders", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const { studentId, academicSessionId, items } = req.body;
        if (typeof studentId !== "string" || !isMongoId(studentId)) throw new ValidationError("'studentId' must be a valid MongoDB ObjectId");
        uuid(academicSessionId, "academicSessionId");
        if (!Array.isArray(items)) throw new ValidationError("items must be an array");
        res.status(201).json(await issueSupplyOrder({ studentId, academicSessionId, createdBy: req.user?.userId ?? "UNKNOWN_USER", items: items.map((item) => ({ catalogItemId: uuid(item.catalogItemId, "catalogItemId"), quantity: Number(item.quantity) })) }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/orders/:id/returns", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const orderId = uuid(req.params.id, "id");
        if (!Array.isArray(req.body.items) || !req.body.items.length) throw new ValidationError("items must be a non-empty array");
        res.json(await returnSupplyItems({ orderId, createdBy: req.user?.userId ?? "UNKNOWN_USER", items: req.body.items.map((item: { orderItemId: unknown; quantity: unknown; reason?: unknown }) => ({ orderItemId: uuid(item.orderItemId, "orderItemId"), quantity: Number(item.quantity), reason: String(item.reason ?? "Return") })) }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

router.post("/orders/:id/exchange", requireRole("ADMIN"), async (req: Request, res: Response) => {
    try {
        const orderId = uuid(req.params.id, "id");
        const { orderItemId, replacementCatalogItemId, quantity, reason = "Size exchange" } = req.body;
        res.json(await exchangeSupplyItem({ orderId, orderItemId: uuid(orderItemId, "orderItemId"), replacementCatalogItemId: uuid(replacementCatalogItemId, "replacementCatalogItemId"), quantity: Number(quantity), reason: String(reason), createdBy: req.user?.userId ?? "UNKNOWN_USER" }));
    } catch (err) { const { status, body } = toErrorResponse(err); res.status(status).json(body); }
});

export default router;
