import { getPool, withTransaction } from "../../config/postgres";
import { ConflictError, NotFoundError, UnprocessableError } from "../../shared/error";

export type SupplyItemType = "STATIONERY" | "UNIFORM";

type CatalogRow = {
    id: string;
    academic_session_id: string;
    class_id: string;
    item_type: SupplyItemType;
    code: string;
    name: string;
    part_name: string | null;
    size: string | null;
    unit_price: string | number;
    opening_quantity: number;
    issued_quantity?: string | number;
    available_quantity?: string | number;
    is_active: boolean;
};

const numberValue = (value: string | number | null | undefined) => Number(value ?? 0);

export async function listSupplyCatalog(input: {
    academicSessionId: string;
    classId?: string;
    itemType?: SupplyItemType;
}) {
    const filters = ["c.academic_session_id = $1"];
    const params: unknown[] = [input.academicSessionId];
    if (input.classId) {
        params.push(input.classId);
        filters.push(`c.class_id = $${params.length}`);
    }
    if (input.itemType) {
        params.push(input.itemType);
        filters.push(`c.item_type = $${params.length}`);
    }
    const { rows } = await getPool().query<CatalogRow>(
        `SELECT c.*,
                COALESCE(SUM(CASE WHEN m.movement_type IN ('ISSUE','EXCHANGE_OUT') THEN -m.quantity_delta ELSE 0 END), 0) AS issued_quantity,
                c.opening_quantity + COALESCE(SUM(m.quantity_delta), 0) AS available_quantity
         FROM annual_supply_catalog c
         LEFT JOIN supply_inventory_movements m ON m.catalog_item_id = c.id
         WHERE ${filters.join(" AND ")}
         GROUP BY c.id
         ORDER BY c.item_type, c.name, c.part_name NULLS FIRST, c.size NULLS FIRST`,
        params
    );
    return rows.map(mapCatalog);
}

export async function createSupplyCatalogItem(input: {
    academicSessionId: string;
    classId: string;
    itemType: SupplyItemType;
    code: string;
    name: string;
    partName?: string;
    size?: string;
    unitPrice: number;
    openingQuantity: number;
    createdBy: string;
}) {
    const { rows } = await getPool().query<CatalogRow>(
        `INSERT INTO annual_supply_catalog
            (academic_session_id, class_id, item_type, code, name, part_name,
             size, unit_price, opening_quantity, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [input.academicSessionId, input.classId, input.itemType, input.code.trim(), input.name.trim(),
            input.partName?.trim() || null, input.size?.trim() || null, input.unitPrice,
            input.openingQuantity, input.createdBy]
    );
    return mapCatalog(rows[0]);
}

export async function listSupplyOrders(input: { academicSessionId?: string; studentId?: string }) {
    const filters: string[] = [];
    const params: unknown[] = [];
    if (input.academicSessionId) {
        params.push(input.academicSessionId);
        filters.push(`o.academic_session_id = $${params.length}`);
    }
    if (input.studentId) {
        params.push(input.studentId);
        filters.push(`o.student_id = $${params.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const { rows } = await getPool().query(
        `SELECT o.id, o.student_id, o.academic_session_id, o.status,
                o.created_by, o.created_at, o.updated_at,
                COALESCE(json_agg(json_build_object(
                    'id', i.id, 'catalogItemId', i.catalog_item_id,
                    'financialChargeId', i.financial_charge_id,
                    'itemType', i.item_type, 'itemName', i.item_name_snapshot,
                    'partName', i.part_name_snapshot, 'size', i.size_snapshot,
                    'unitPrice', i.unit_price_snapshot, 'quantity', i.quantity
                ) ORDER BY i.created_at) FILTER (WHERE i.id IS NOT NULL), '[]') AS items
         FROM student_supply_orders o
         LEFT JOIN student_supply_order_items i ON i.order_id = o.id
         ${where}
         GROUP BY o.id
         ORDER BY o.created_at DESC`,
        params
    );
    return rows;
}

export async function issueSupplyOrder(input: {
    studentId: string;
    academicSessionId: string;
    createdBy: string;
    items: Array<{ catalogItemId: string; quantity: number }>;
}) {
    if (!input.items.length) throw new UnprocessableError("At least one supply item is required");
    return withTransaction(async (client) => {
        const account = await client.query("SELECT student_id FROM student_financial_accounts WHERE student_id = $1 FOR UPDATE", [input.studentId]);
        if (!account.rowCount) throw new NotFoundError("Student financial account", input.studentId);

        const uniqueIds = [...new Set(input.items.map((item) => item.catalogItemId))];
        if (uniqueIds.length !== input.items.length) throw new ConflictError("Each catalog item may appear only once in an order");
        const { rows: catalogRows } = await client.query<CatalogRow>(
            `SELECT c.*, c.opening_quantity + COALESCE(SUM(m.quantity_delta), 0) AS available_quantity
             FROM annual_supply_catalog c
             LEFT JOIN supply_inventory_movements m ON m.catalog_item_id = c.id
             WHERE c.id = ANY($1::uuid[]) AND c.academic_session_id = $2 AND c.is_active = true
             GROUP BY c.id`,
            [uniqueIds, input.academicSessionId]
        );
        if (catalogRows.length !== uniqueIds.length) throw new NotFoundError("One or more catalog items");
        const catalog = new Map(catalogRows.map((row) => [row.id, row]));
        for (const item of input.items) {
            const row = catalog.get(item.catalogItemId)!;
            if (!Number.isInteger(item.quantity) || item.quantity <= 0) throw new UnprocessableError("Quantity must be a positive integer");
            if (numberValue(row.available_quantity) < item.quantity) throw new ConflictError(`Insufficient stock for '${row.name}'`);
        }

        const { rows: orders } = await client.query(
            `INSERT INTO student_supply_orders (student_id, academic_session_id, status, created_by)
             VALUES ($1,$2,'ISSUED',$3) RETURNING id, student_id, academic_session_id, status, created_by, created_at, updated_at`,
            [input.studentId, input.academicSessionId, input.createdBy]
        );
        const order = orders[0];
        const items = [];
        for (const requested of input.items) {
            const row = catalog.get(requested.catalogItemId)!;
            const { rows } = await client.query(
                `INSERT INTO student_supply_order_items
                    (order_id, catalog_item_id, item_type, item_name_snapshot,
                     part_name_snapshot, size_snapshot, unit_price_snapshot, quantity)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
                [order.id, row.id, row.item_type, row.name, row.part_name, row.size,
                    row.unit_price, requested.quantity]
            );
            const itemId = rows[0].id;
            const amount = numberValue(row.unit_price) * requested.quantity;
            const category = row.item_type === "STATIONERY" ? "STATIONERY" : "UNIFORM";
            const priority = row.item_type === "STATIONERY" ? 10 : 20;
            const { rows: charges } = await client.query(
                `INSERT INTO financial_charges
                    (student_id, academic_session_id, category, source_type,
                     source_entity_id, description, amount, priority, created_by)
                 VALUES ($1,$2,$3,'SUPPLY_ORDER_ITEM',$4,$5,$6,$7,$8) RETURNING id`,
                [input.studentId, input.academicSessionId, category, itemId,
                    `${row.name}${row.part_name ? ` - ${row.part_name}` : ""}${row.size ? ` (${row.size})` : ""} x${requested.quantity}`,
                    amount, priority, input.createdBy]
            );
            await client.query(`UPDATE student_supply_order_items SET financial_charge_id = $1 WHERE id = $2`, [charges[0].id, itemId]);
            await client.query(
                `INSERT INTO supply_inventory_movements
                    (catalog_item_id, order_item_id, movement_type, quantity_delta, performed_by)
                 VALUES ($1,$2,'ISSUE',$3,$4)`,
                [row.id, itemId, -requested.quantity, input.createdBy]
            );
            items.push({ id: itemId, catalogItemId: row.id, financialChargeId: charges[0].id, itemType: row.item_type, itemName: row.name, partName: row.part_name, size: row.size, unitPrice: numberValue(row.unit_price), quantity: requested.quantity });
        }
        return { ...order, items };
    });
}

export async function returnSupplyItems(input: {
    orderId: string;
    createdBy: string;
    items: Array<{ orderItemId: string; quantity: number; reason: string }>;
}) {
    return withTransaction(async (client) => {
        const { rows: orderRows } = await client.query(`SELECT id, status FROM student_supply_orders WHERE id = $1 FOR UPDATE`, [input.orderId]);
        if (!orderRows[0]) throw new NotFoundError("Supply order", input.orderId);
        for (const request of input.items) {
            const { rows } = await client.query(
                `SELECT i.id, i.catalog_item_id, i.financial_charge_id, i.quantity, i.unit_price_snapshot,
                        COALESCE(SUM(CASE WHEN m.movement_type = 'RETURN' THEN m.quantity_delta ELSE 0 END), 0) AS returned
                 FROM student_supply_order_items i
                 LEFT JOIN supply_inventory_movements m ON m.order_item_id = i.id
                 WHERE i.id = $1 AND i.order_id = $2
                 GROUP BY i.id`,
                [request.orderItemId, input.orderId]
            );
            const item = rows[0];
            if (!item) throw new NotFoundError("Supply order item", request.orderItemId);
            const remaining = Number(item.quantity) - Number(item.returned);
            if (!Number.isInteger(request.quantity) || request.quantity <= 0 || request.quantity > remaining) throw new UnprocessableError("Return quantity exceeds the unreturned quantity");
            await client.query(`INSERT INTO supply_inventory_movements (catalog_item_id, order_item_id, movement_type, quantity_delta, reason, performed_by) VALUES ($1,$2,'RETURN',$3,$4,$5)`, [item.catalog_item_id, item.id, request.quantity, request.reason.trim(), input.createdBy]);
            await client.query(`INSERT INTO financial_charge_adjustments (charge_id, type, amount, reason, approved_by) VALUES ($1,'DISCOUNT',$2,$3,$4)`, [item.financial_charge_id, -numberValue(item.unit_price_snapshot) * request.quantity, `Supply return: ${request.reason.trim()}`, input.createdBy]);
        }
        const { rows: remaining } = await client.query(`SELECT COUNT(*)::int AS count FROM student_supply_order_items i LEFT JOIN supply_inventory_movements m ON m.order_item_id = i.id AND m.movement_type = 'RETURN' WHERE i.order_id = $1 GROUP BY i.id HAVING COALESCE(SUM(m.quantity_delta),0) < MAX(i.quantity)`, [input.orderId]);
        await client.query(`UPDATE student_supply_orders SET status = $1, updated_at = now() WHERE id = $2`, [remaining.length ? "PARTIALLY_RETURNED" : "RETURNED", input.orderId]);
        return { success: true, status: remaining.length ? "PARTIALLY_RETURNED" : "RETURNED" };
    });
}

export async function exchangeSupplyItem(input: {
    orderId: string;
    orderItemId: string;
    replacementCatalogItemId: string;
    quantity: number;
    reason: string;
    createdBy: string;
}) {
    return withTransaction(async (client) => {
        const { rows: orderRows } = await client.query(`SELECT id, student_id, academic_session_id FROM student_supply_orders WHERE id = $1 FOR UPDATE`, [input.orderId]);
        const order = orderRows[0];
        if (!order) throw new NotFoundError("Supply order", input.orderId);
        const { rows: oldRows } = await client.query(
            `SELECT i.id, i.catalog_item_id, i.financial_charge_id, i.quantity,
                    i.unit_price_snapshot, COALESCE(SUM(m.quantity_delta),0) AS returned
             FROM student_supply_order_items i
             LEFT JOIN supply_inventory_movements m ON m.order_item_id = i.id AND m.movement_type = 'RETURN'
             WHERE i.id = $1 AND i.order_id = $2 GROUP BY i.id`,
            [input.orderItemId, input.orderId]
        );
        const oldItem = oldRows[0];
        if (!oldItem) throw new NotFoundError("Supply order item", input.orderItemId);
        if (!Number.isInteger(input.quantity) || input.quantity <= 0 || input.quantity > Number(oldItem.quantity) - Number(oldItem.returned)) throw new UnprocessableError("Exchange quantity exceeds the unreturned quantity");
        const { rows: replacementRows } = await client.query<CatalogRow>(
            `SELECT c.*, c.opening_quantity + COALESCE(SUM(m.quantity_delta),0) AS available_quantity
             FROM annual_supply_catalog c LEFT JOIN supply_inventory_movements m ON m.catalog_item_id = c.id
             WHERE c.id = $1 AND c.academic_session_id = $2 AND c.is_active = true GROUP BY c.id`,
            [input.replacementCatalogItemId, order.academic_session_id]
        );
        const replacement = replacementRows[0];
        if (!replacement) throw new NotFoundError("Replacement catalog item", input.replacementCatalogItemId);
        if (numberValue(replacement.available_quantity) < input.quantity) throw new ConflictError(`Insufficient stock for '${replacement.name}'`);

        await client.query(`INSERT INTO supply_inventory_movements (catalog_item_id, order_item_id, movement_type, quantity_delta, reason, performed_by) VALUES ($1,$2,'RETURN',$3,$4,$5)`, [oldItem.catalog_item_id, oldItem.id, input.quantity, `Exchange: ${input.reason}`, input.createdBy]);
        await client.query(`INSERT INTO financial_charge_adjustments (charge_id, type, amount, reason, approved_by) VALUES ($1,'DISCOUNT',$2,$3,$4)`, [oldItem.financial_charge_id, -numberValue(oldItem.unit_price_snapshot) * input.quantity, `Supply exchange return: ${input.reason}`, input.createdBy]);
        const { rows: newItems } = await client.query(`INSERT INTO student_supply_order_items (order_id, catalog_item_id, item_type, item_name_snapshot, part_name_snapshot, size_snapshot, unit_price_snapshot, quantity) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [order.id, replacement.id, replacement.item_type, replacement.name, replacement.part_name, replacement.size, replacement.unit_price, input.quantity]);
        const newItemId = newItems[0].id;
        const amount = numberValue(replacement.unit_price) * input.quantity;
        const category = replacement.item_type === "STATIONERY" ? "STATIONERY" : "UNIFORM";
        const priority = replacement.item_type === "STATIONERY" ? 10 : 20;
        const { rows: charges } = await client.query(`INSERT INTO financial_charges (student_id, academic_session_id, category, source_type, source_entity_id, description, amount, priority, created_by) VALUES ($1,$2,$3,'SUPPLY_ORDER_ITEM',$4,$5,$6,$7,$8) RETURNING id`, [order.student_id, order.academic_session_id, category, newItemId, `${replacement.name}${replacement.part_name ? ` - ${replacement.part_name}` : ""}${replacement.size ? ` (${replacement.size})` : ""} x${input.quantity}`, amount, priority, input.createdBy]);
        await client.query(`UPDATE student_supply_order_items SET financial_charge_id = $1 WHERE id = $2`, [charges[0].id, newItemId]);
        await client.query(`INSERT INTO supply_inventory_movements (catalog_item_id, order_item_id, movement_type, quantity_delta, reason, performed_by) VALUES ($1,$2,'ISSUE',$3,$4,$5)`, [replacement.id, newItemId, -input.quantity, `Exchange replacement: ${input.reason}`, input.createdBy]);
        return { success: true, replacementItemId: newItemId, replacementChargeId: charges[0].id };
    });
}

function mapCatalog(row: CatalogRow) {
    return {
        id: row.id, academicSessionId: row.academic_session_id, classId: row.class_id,
        itemType: row.item_type, code: row.code, name: row.name, partName: row.part_name,
        size: row.size, unitPrice: numberValue(row.unit_price), openingQuantity: row.opening_quantity,
        issuedQuantity: numberValue(row.issued_quantity), availableQuantity: numberValue(row.available_quantity),
        isActive: row.is_active,
    };
}
