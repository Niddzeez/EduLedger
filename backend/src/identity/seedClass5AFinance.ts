import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { ClassModel } from "./models/Class.model";
import { Student } from "./models/Student.model";
import { connectPostgres, getPool, withTransaction } from "../config/postgres";
import { provisionFinancialAccount, recordNormalizedPayment } from "../finance/services/normalizedFinance.service";

const SEED_USER = "seed-class5a";
const SEED_PREFIX = "[SEED 5A]";

const feeComponents = [
  { name: `${SEED_PREFIX} Tuition Term 1`, amount: 6000, mandatory: true },
  { name: `${SEED_PREFIX} Tuition Term 2`, amount: 6000, mandatory: true },
  { name: `${SEED_PREFIX} Annual Activities`, amount: 2000, mandatory: false },
];

const catalogDefinitions = [
  { type: "STATIONERY", code: "SEED-5A-NOTEBOOK", name: `${SEED_PREFIX} Notebook Pack`, part: null, size: null, price: 450, quantity: 30 },
  { type: "STATIONERY", code: "SEED-5A-MATH", name: `${SEED_PREFIX} Mathematics Books`, part: null, size: null, price: 650, quantity: 30 },
  { type: "UNIFORM", code: "SEED-5A-SHIRT-30", name: `${SEED_PREFIX} School Uniform`, part: "Shirt", size: "30", price: 700, quantity: 20 },
  { type: "UNIFORM", code: "SEED-5A-TROUSER-30", name: `${SEED_PREFIX} School Uniform`, part: "Trousers", size: "30", price: 900, quantity: 20 },
  { type: "UNIFORM", code: "SEED-5A-TIE", name: `${SEED_PREFIX} School Uniform`, part: "Tie", size: "Child", price: 250, quantity: 20 },
] as const;

const paymentPlan = [
  1500, 2500, 7000, 0, 9000,
  500, 0, 12000, 3000, 0,
];

async function getOpenSession() {
  const { rows } = await getPool().query<{ id: string; name: string }>(
    `SELECT id, name
     FROM academic_sessions
     WHERE is_closed = false
     ORDER BY (CURRENT_DATE BETWEEN start_date AND end_date) DESC, start_date DESC
     LIMIT 1`
  );
  if (!rows[0]) throw new Error("No open academic session exists");
  return rows[0];
}

async function seedFeeStructure(classId: string, sessionId: string) {
  const existing = await getPool().query<{ id: string; status: string; components: unknown }>(
    `SELECT id, status, components
     FROM fee_structures
     WHERE class_id = $1 AND academic_session_id = $2
     ORDER BY created_at ASC
     LIMIT 1`,
    [classId, sessionId]
  );

  if (existing.rows[0]) {
    const structure = existing.rows[0];
    const hasSeedComponents = Array.isArray(structure.components)
      && (structure.components as Array<{ name?: string }>).some((component) => component.name?.startsWith(SEED_PREFIX));
    if (!hasSeedComponents) {
      await getPool().query(
        `UPDATE fee_structures
         SET components = $1::jsonb, status = 'ACTIVE'
         WHERE id = $2`,
        [JSON.stringify(feeComponents.map((component) => ({ ...component, id: randomUUID() }))), structure.id]
      );
    } else if (structure.status !== "ACTIVE") {
      await getPool().query(`UPDATE fee_structures SET status = 'ACTIVE' WHERE id = $1`, [structure.id]);
    }
    return structure.id;
  }

  const { rows } = await getPool().query<{ id: string }>(
    `INSERT INTO fee_structures (class_id, academic_session_id, status, components)
     VALUES ($1, $2, 'ACTIVE', $3::jsonb)
     RETURNING id`,
    [classId, sessionId, JSON.stringify(feeComponents.map((component) => ({ ...component, id: randomUUID() })))]
  );
  return rows[0].id;
}

async function seedTuitionCharges(studentId: string, classId: string, sessionId: string, structureId: string) {
  for (const component of feeComponents) {
    const exists = await getPool().query(
      `SELECT 1 FROM financial_charges
       WHERE student_id = $1 AND academic_session_id = $2
         AND source_type = 'FEE_STRUCTURE'
         AND source_entity_id = $3 AND description = $4
       LIMIT 1`,
      [studentId, sessionId, structureId, component.name]
    );
    if (exists.rowCount) continue;

    await getPool().query(
      `INSERT INTO financial_charges
        (student_id, academic_session_id, category, source_type,
         source_entity_id, description, amount, priority, created_by)
       VALUES ($1, $2, 'TUITION', 'FEE_STRUCTURE', $3, $4, $5, 30, $6)`,
      [studentId, sessionId, structureId, component.name, component.amount, SEED_USER]
    );
  }
}

async function seedCatalog(classId: string, sessionId: string) {
  const items = [];
  for (const definition of catalogDefinitions) {
    await getPool().query(
      `INSERT INTO annual_supply_catalog
        (academic_session_id, class_id, item_type, code, name, part_name,
         size, unit_price, opening_quantity, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (academic_session_id, code) DO UPDATE SET
         name = EXCLUDED.name,
         part_name = EXCLUDED.part_name,
         size = EXCLUDED.size,
         unit_price = EXCLUDED.unit_price,
         is_active = true`,
      [sessionId, classId, definition.type, definition.code, definition.name,
        definition.part, definition.size, definition.price, definition.quantity, SEED_USER]
    );
    const { rows } = await getPool().query<{ id: string }>(
      `SELECT id FROM annual_supply_catalog WHERE academic_session_id = $1 AND code = $2`,
      [sessionId, definition.code]
    );
    items.push({ ...definition, id: rows[0].id });
  }
  return items;
}

async function seedSupplyOrder(input: {
  studentId: string;
  sessionId: string;
  catalogItems: Array<{ id: string; type: string; name: string; part: string | null; size: string | null; price: number }>;
  quantities: number[];
}) {
  const existing = await getPool().query<{ id: string }>(
    `SELECT id FROM student_supply_orders
     WHERE student_id = $1 AND academic_session_id = $2 AND created_by = $3
     LIMIT 1`,
    [input.studentId, input.sessionId, SEED_USER]
  );
  if (existing.rowCount) return existing.rows[0].id;

  return withTransaction(async (client) => {
    const { rows: orders } = await client.query<{ id: string }>(
      `INSERT INTO student_supply_orders (student_id, academic_session_id, status, created_by)
       VALUES ($1,$2,'ISSUED',$3) RETURNING id`,
      [input.studentId, input.sessionId, SEED_USER]
    );
    const orderId = orders[0].id;

    for (let index = 0; index < input.catalogItems.length; index += 1) {
      const quantity = input.quantities[index] ?? 0;
      if (quantity <= 0) continue;
      const catalog = input.catalogItems[index];
      const { rows: itemRows } = await client.query<{ id: string }>(
        `INSERT INTO student_supply_order_items
          (order_id, catalog_item_id, item_type, item_name_snapshot,
           part_name_snapshot, size_snapshot, unit_price_snapshot, quantity)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [orderId, catalog.id, catalog.type, catalog.name, catalog.part,
          catalog.size, catalog.price, quantity]
      );
      const orderItemId = itemRows[0].id;
      const category = catalog.type === "STATIONERY" ? "STATIONERY" : "UNIFORM";
      const priority = catalog.type === "STATIONERY" ? 10 : 20;
      const amount = catalog.price * quantity;
      const { rows: chargeRows } = await client.query<{ id: string }>(
        `INSERT INTO financial_charges
          (student_id, academic_session_id, category, source_type,
           source_entity_id, description, amount, priority, created_by)
         VALUES ($1,$2,$3,'SUPPLY_ORDER_ITEM',$4,$5,$6,$7,$8) RETURNING id`,
        [input.studentId, input.sessionId, category, orderItemId,
          `${catalog.name}${catalog.part ? ` - ${catalog.part}` : ""}${catalog.size ? ` (${catalog.size})` : ""} x${quantity}`,
          amount, priority, SEED_USER]
      );
      await client.query(`UPDATE student_supply_order_items SET financial_charge_id = $1 WHERE id = $2`, [chargeRows[0].id, orderItemId]);
      await client.query(
        `INSERT INTO supply_inventory_movements
          (catalog_item_id, order_item_id, movement_type, quantity_delta, reason, performed_by)
         VALUES ($1,$2,'ISSUE',$3,$4,$5)`,
        [catalog.id, orderItemId, -quantity, "Seed test issue", SEED_USER]
      );
    }
    return orderId;
  });
}

async function seedPayments(studentIds: string[], sessionId: string) {
  const results = [];
  for (let index = 0; index < studentIds.length; index += 1) {
    const amount = paymentPlan[index];
    if (!amount) {
      results.push({ studentId: studentIds[index], amount: 0, status: "NO_PAYMENT" });
      continue;
    }
    const reference = `SEED-5A-PAY-${String(index + 1).padStart(2, "0")}`;
    const existing = await getPool().query(`SELECT 1 FROM financial_payments WHERE reference = $1 LIMIT 1`, [reference]);
    if (existing.rowCount) {
      results.push({ studentId: studentIds[index], amount, status: "EXISTS" });
      continue;
    }
    const payment = await recordNormalizedPayment({
      studentId: studentIds[index],
      academicSessionId: sessionId,
      amount,
      mode: index % 3 === 0 ? "CASH" : index % 3 === 1 ? "UPI" : "BANK",
      collectedBy: "Seed Collector",
      performedBy: SEED_USER,
      reference,
    });
    results.push({ studentId: studentIds[index], amount, status: "CREATED", paymentId: payment.id });
  }
  return results;
}

async function seed(): Promise<void> {
  await mongoose.connect(process.env.MONGO_URI!);
  await connectPostgres();

  const session = await getOpenSession();
  const classDocument = await ClassModel.findOne({ ClassName: "5" }).lean();
  if (!classDocument) throw new Error("Class 5 does not exist; run the student seed first");
  const classId = String(classDocument._id);
  const students = await Student.find({ classID: classId, sectionID: { $exists: true } }).sort({ email: 1 }).limit(10).lean();
  if (students.length < 10) throw new Error(`Expected at least 10 Class 5 students, found ${students.length}`);

  const structureId = await seedFeeStructure(classId, session.id);
  const catalogItems = await seedCatalog(classId, session.id);
  const catalogByCode = new Map(catalogItems.map((item) => [item.code, item]));
  const orderTemplates = [
    [1, 1, 1, 1, 1], [1, 0, 1, 1, 0], [2, 1, 0, 0, 1], [1, 0, 1, 0, 0],
    [0, 1, 1, 1, 1], [1, 1, 0, 1, 0], [0, 1, 0, 0, 1], [1, 0, 1, 1, 0],
    [1, 1, 1, 0, 0], [0, 0, 1, 1, 1],
  ];

  for (const student of students) {
    await provisionFinancialAccount(String(student._id));
    await seedTuitionCharges(String(student._id), classId, session.id, structureId);
  }
  for (let index = 0; index < students.length; index += 1) {
    await seedSupplyOrder({
      studentId: String(students[index]._id),
      sessionId: session.id,
      catalogItems: [
        catalogByCode.get("SEED-5A-NOTEBOOK")!,
        catalogByCode.get("SEED-5A-MATH")!,
        catalogByCode.get("SEED-5A-SHIRT-30")!,
        catalogByCode.get("SEED-5A-TROUSER-30")!,
        catalogByCode.get("SEED-5A-TIE")!,
      ],
      quantities: orderTemplates[index],
    });
  }

  const payments = await seedPayments(students.map((student) => String(student._id)), session.id);
  console.log(JSON.stringify({
    session: { id: session.id, name: session.name },
    classId,
    feeStructureId: structureId,
    studentsSeeded: students.length,
    supplyCatalogItems: catalogItems.length,
    supplyOrders: orderTemplates.length,
    payments,
  }, null, 2));
}

seed()
  .catch((error) => {
    console.error("Failed to seed Class 5A finance data:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
    try { await getPool().end(); } catch { /* PostgreSQL may not have connected */ }
  });
