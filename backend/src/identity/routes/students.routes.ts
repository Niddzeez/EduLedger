import { Router, Request, Response } from "express";
import { Student } from "../models/Student.model";
import { mapStudent } from "../models/student.mapper";
import { toErrorResponse, NotFoundError, ValidationError } from "../../shared/error";
import { validateStudentStatus, requireFields } from "../../shared/validators";
import { requireRole } from "../../auth/middleware/requireRole";

const router = Router();

// ---------------------------------------------------------------------------
// GET /api/students
// List all students
// ---------------------------------------------------------------------------
router.get("/", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const skip = (page - 1) * limit;

    const status = req.query.status as string | undefined;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

    const filter: any = {};
    if (status) filter.status = status;
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const expression = new RegExp(escaped, "i");
      filter.$or = [
        { firstName: expression },
        { lastName: expression },
        { phoneNumber: expression },
        { email: expression },
        { "father.name": expression },
        { "mother.name": expression },
      ];
    }

    const [students, total] = await Promise.all([
      Student.find(filter)
        .skip(skip)
        .limit(limit)
        .lean(),
      Student.countDocuments(filter),
    ]);

    res.json({
      data: students.map(mapStudent),
      total,
      page,
      limit,
    });
  } catch (err) {
    const { status, body } = toErrorResponse(err);
    res.status(status).json(body);
  }
});

// ---------------------------------------------------------------------------
// GET /api/students/:id
// Get a single student by ID
// Fix 6: duplicate route removed — this is the single, safe version
// ---------------------------------------------------------------------------
router.get("/:id", async (req: Request, res: Response) => {
  try {
    const student = await Student.findById(req.params.id).lean();
    if (!student) throw new NotFoundError("Student", req.params.id);
    res.json(mapStudent(student));
  } catch (err) {
    const { status, body } = toErrorResponse(err);
    res.status(status).json(body);
  }
});

// ---------------------------------------------------------------------------
// POST /api/students
// Admit a new student
// ---------------------------------------------------------------------------
router.post("/", requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    requireFields(req.body, ["firstName", "lastName", "gender", "dateOfBirth", "phoneNumber", "nationality"]);
    const student = await Student.create(req.body);
    res.status(201).json(mapStudent(student.toObject()));
  } catch (err) {
    const { status, body } = toErrorResponse(err);
    res.status(status).json(body);
  }
});

// ---------------------------------------------------------------------------
// PATCH /api/students/:id/status
// Update enrollment status
// Fix 8: status is validated against the StudentStatus enum before DB write
// ---------------------------------------------------------------------------
router.patch("/:id/status", requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const status = validateStudentStatus(req.body.status);

    const student = await Student.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    ).lean();

    if (!student) throw new NotFoundError("Student", req.params.id);
    res.json(mapStudent(student));
  } catch (err) {
    const { status, body } = toErrorResponse(err);
    res.status(status).json(body);
  }
});

// ---------------------------------------------------------------------------
// PATCH /api/students/:id/assignment
// Assign student to a class and section
// ---------------------------------------------------------------------------
router.patch("/:id/assignment", requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    requireFields(req.body, ["classID", "sectionID"]);
    const { classID, sectionID } = req.body;

    const student = await Student.findByIdAndUpdate(
      req.params.id,
      { classID, sectionID },
      { new: true, runValidators: true }
    ).lean();

    if (!student) throw new NotFoundError("Student", req.params.id);
    res.json(mapStudent(student));
  } catch (err) {
    const { status, body } = toErrorResponse(err);
    res.status(status).json(body);
  }
});

// ---------------------------------------------------------------------------
// PATCH /api/students/:id
// Generic partial update — supports profile edits from StudentContext.updateStudent()
// Fix 7: this endpoint was missing, causing StudentContext.updateStudent() to fail silently
//
// Security note: classID/sectionID changes must go through /assignment
// and status changes must go through /status to preserve explicit command semantics.
// This route guards against those fields being set via generic update.
// ---------------------------------------------------------------------------
router.patch("/:id", requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    // Allowed fields for update
    const allowedFields = [
      "firstName",
      "lastName",
      "gender",
      "dateOfBirth",
      "email",
      "phoneNumber",
      "nationality",
      "address",
      "father",
      "mother",
      "academic",
      "status",
      "classID",
      "sectionID",
      "aadhaarNumber",
      "religion",
      "caste",
      "category",
      "minorityStatus",
      "disabilityStatus",
      "medicalConditions",
      "bloodGroup",
      "emergencyContact",
      "guardianName",
      "transportationNeeds",
      "totalSiblings",
      "pictureUrl"
    ];

    // Build safeUpdates using whitelist
    const safeUpdates = allowedFields.reduce((acc: any, field) => {
      if (req.body[field] !== undefined) {
        acc[field] = req.body[field];
      }
      return acc;
    }, {});

    // Protect command-specific fields from being set via the generic update path
    if (req.body.status !== undefined || req.body.classID !== undefined || req.body.sectionID !== undefined) {
      throw new ValidationError(
        "Use /status for status changes and /assignment for class/section changes"
      );
    }

    if (Object.keys(safeUpdates).length === 0) {
      throw new ValidationError("No updatable fields provided");
    }

    const student = await Student.findByIdAndUpdate(
      req.params.id,
      safeUpdates,
      { new: true, runValidators: true }
    ).lean();

    if (!student) throw new NotFoundError("Student", req.params.id);
    res.json(mapStudent(student));
  } catch (err) {
    const { status, body } = toErrorResponse(err);
    res.status(status).json(body);
  }
});

export default router;
