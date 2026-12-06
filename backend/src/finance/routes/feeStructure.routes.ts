import { Router, Request, Response } from "express";
import { feeStructureService, FeeStructure, FeeComponent } from "../services/feeStructure.service";
import { requireRole } from "../../auth/middleware/requireRole";
import { requireAuth } from "../../auth/middleware/requireAuth";
import { getPool } from "../../config/postgres";
import {
    toErrorResponse,
    ValidationError,
    NotFoundError,
} from "../../shared/error";
import { Student } from "../../identity/models/Student.model";
import {
    createNormalizedCharge,
    getFinancialAccountSnapshot,
    provisionFinancialAccount,
} from "../services/normalizedFinance.service";
const router = Router();

// GET /api/fee-structures
router.get("/", requireAuth, async (_req: Request, res: Response): Promise<void> => {
    try {
        const { sessionId } = _req.query;
        const structures = await feeStructureService.getAll(typeof sessionId === "string" ? sessionId : undefined);
        res.json(structures);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/fee-structures
router.post("/", requireAuth, requireRole("ADMIN"), async (req: Request, res: Response): Promise<void> => {
    try {
        const { classId, academicSessionId } = req.body;
        if (!classId || !academicSessionId) {
            throw new ValidationError("Missing required fields: classId, academicSessionId");
        }

        const created = await feeStructureService.create(classId, academicSessionId);
        res.status(201).json(created);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/fee-structures/:id/components
router.post("/:id/components", requireAuth, requireRole("ADMIN"), async (req: Request, res: Response): Promise<void> => {
    try {
        const id = req.params.id as string;
        const { name, amount, mandatory } = req.body;
        if (!name || amount === undefined || mandatory === undefined) {
            throw new ValidationError("Missing required fields: name, amount, mandatory");
        }

        const updated = await feeStructureService.addComponent(id, name, amount, mandatory);
        res.status(201).json(updated);
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// DELETE /api/fee-structures/:id/components/:componentId
router.delete("/:id/components/:componentId", requireAuth, requireRole("ADMIN"), async (req: Request, res: Response): Promise<void> => {
    try {
        const id = req.params.id as string;
        const componentId = req.params.componentId as string;
        const updated = await feeStructureService.removeComponent(id, componentId);
        res.json({ success: true, structure: updated });
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// POST /api/fee-structures/:id/activate
router.post("/:id/activate", requireAuth, requireRole("ADMIN"), async (req: Request, res: Response): Promise<void> => {
    try {
        const id = req.params.id as string;
        await feeStructureService.activate(id);
        res.json({ success: true, message: "Fee structure activated" });
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// Generate idempotent normalized charges for every active student in the
// template's class. Opening a student profile does not mutate finance.
router.post("/:id/generate-charges", requireAuth, requireRole("ADMIN"), async (req: Request, res: Response): Promise<void> => {
    try {
        const structureId = String(req.params.id);
        const structures = await feeStructureService.getAll();
        const structure = structures.find((item) => item.id === structureId);
        if (!structure) throw new NotFoundError("Fee structure", structureId);
        if (structure.status !== "ACTIVE") {
            throw new ValidationError("Only ACTIVE fee structures can generate charges");
        }

        const students = await Student.find({
            status: "Active",
            classID: structure.classId,
        }).select("_id").lean();

        let createdCount = 0;
        let skippedCount = 0;
        for (const student of students) {
            const studentId = String(student._id);
            await provisionFinancialAccount(studentId);
            const snapshot = await getFinancialAccountSnapshot(studentId, structure.academicSessionId);
            const alreadyGenerated = snapshot?.charges.some((charge) =>
                charge.academicSessionId === structure.academicSessionId &&
                charge.sourceType === "FEE_STRUCTURE"
            );
            if (alreadyGenerated) {
                skippedCount++;
                continue;
            }
            for (const component of structure.components) {
                await createNormalizedCharge({
                    studentId,
                    academicSessionId: structure.academicSessionId,
                    category: "TUITION",
                    sourceType: "FEE_STRUCTURE",
                    sourceEntityId: structure.id,
                    description: component.name,
                    amount: Number(component.amount),
                    createdBy: req.user?.userId ?? "UNKNOWN_USER",
                });
                createdCount++;
            }
        }
        res.json({ success: true, studentCount: students.length, createdCount, skippedCount });
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});

// DELETE /api/fee-structures/:id
router.delete("/:id", requireAuth, requireRole("ADMIN"), async (req: Request, res: Response): Promise<void> => {
    try {
        const id = req.params.id as string;

        // Only DRAFT structures can be deleted
        const pool = getPool();
        const { rows } = await pool.query(
            `SELECT status FROM fee_structures WHERE id = $1`,
            [id]
        );

        if (rows.length === 0) {
            res.status(404).json({ error: "Fee structure not found" });
            return;
        }

        if (rows[0].status !== "DRAFT") {
            res.status(409).json({ error: "Only DRAFT fee structures can be deleted" });
            return;
        }

        await pool.query(`DELETE FROM fee_structures WHERE id = $1`, [id]);
        res.json({ success: true });
    } catch (err) {
        const { status, body } = toErrorResponse(err);
        res.status(status).json(body);
    }
});



// POST /api/fee-structures/clone
router.post(
  "/clone",
  requireAuth,
  requireRole("ADMIN"),
  async (req: Request, res: Response) => {
    try {
      const { fromSessionId, toSessionId } = req.body;

      if (!fromSessionId || !toSessionId) {
        throw new ValidationError("Missing fromSessionId or toSessionId");
      }

      const pool = getPool();

      // 1. Fetch source fee structures
      const sourceStructures = await feeStructureService.getAll(fromSessionId);

      if (sourceStructures.length === 0) {
        throw new ValidationError("No fee structures found to clone");
      }

      // 2. Check existing structures in target
      const existingStructures = await feeStructureService.getAll(toSessionId);
      const existingClassIds = new Set(
        existingStructures.map((fs) => fs.classId)
      );

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const created: any[] = [];

        for (const fs of sourceStructures) {
          // Skip if already exists
          if (existingClassIds.has(fs.classId)) continue;

          const { rows } = await client.query(
            `
            INSERT INTO fee_structures 
            (class_id, academic_session_id, status, components)
            VALUES ($1, $2, 'DRAFT', $3::jsonb)
            RETURNING id, class_id as "classId", academic_session_id as "academicSessionId", status, components
            `,
            [fs.classId, toSessionId, JSON.stringify(fs.components)]
          );

          created.push(rows[0]);
        }

        await client.query("COMMIT");

        res.json({
          success: true,
          createdCount: created.length,
          message: `Cloned ${created.length} fee structures`,
        });

      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }

    } catch (err) {
      const { status, body } = toErrorResponse(err);
      res.status(status).json(body);
    }
  }
);

export default router;
