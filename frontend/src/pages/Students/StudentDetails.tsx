import { useParams, useNavigate } from "react-router-dom";
import type { Student } from "../../types/Student";
import type { FinancialAccountSnapshot } from "../../types/Finance";
import { summarizeAccount } from "../../types/Finance";
import type { SupplyOrder } from "../../types/Supply";
import { apiClient } from "../../services/apiClient";
import "../../styles/Students.css";                          // ✅ main CSS
import { useStudents } from "../../context/StudentContext";
import { useClasses } from "../../context/ClassContext";
import { useSections } from "../../context/SectionContext";
import { useState, useEffect } from "react";
import { useFinance } from "../../context/FinanceContext";
import { useFeeStructures } from "../../context/FeeStructureContext";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { useAuth } from "../../context/AuthContext";
import { can } from "../../auth/permissions";
import { printAdmission } from "../../utils/printAdmission"; // adjust path

/* ── UI helper ── */
function getInitials(first: string, last: string): string {
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

function StudentDetails() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  const { students, UpdateStudentStatus, assignStudenttoSection } = useStudents();
  const { orderedClasses } = useClasses();                  // ✅ correct field
  const { sections, loadAllSections } = useSections();             // ✅ loadAllSections kept
  const { role, name } = useAuth();                     // ✅ name kept

  const { getAccountSnapshot, refreshAccountSnapshot, recordPayment, addAdjustment } = useFinance();

  const {
    activeYear,
    academicYears,
    setActiveYear,
    isYearClosed,
  } = useAcademicYear();                                           // ✅ correct fields

  // ✅ Local derived helpers — same as main
  const academicYearID = activeYear?.id || "";
  const academicYear = activeYear?.name || "";
  const availableYears = academicYears.map((y) => y.name);
  const setAcademicYear = (n: string) => {
    const yearId = academicYears.find((y) => y.name === n)?.id;
    if (yearId) setActiveYear(yearId);
  };

  const { getActiveFeeStructure } = useFeeStructures();

  const student: Student | undefined = students.find((s) => s.id === id);

  /* ── Local UI state ── */
  const [tempClassID, setTempClassID] = useState("");
  const [tempSectionID, setTempSectionID] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMode, setPaymentMode] =
    useState<"CASH" | "UPI" | "BANK" | "CARD" | "CHEQUE">("CASH");
  const [reference, setReference] = useState("");
  const [adjType, setAdjType] =
    useState<"DISCOUNT" | "CONCESSION" | "WAIVER" | "EXTRA" | "LATE_FEE">("DISCOUNT");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [adjScope, setAdjScope] = useState<"TUITION" | "STATIONERY" | "UNIFORM" | "TRIP" | "OTHER" | "ALL">("TUITION");
  const [adjUnit, setAdjUnit] = useState<"FIXED" | "PERCENT">("PERCENT");

  /* ── Financial account & derived data (async) ── */
  const [account, setAccount] = useState<FinancialAccountSnapshot | null>(null);
  const [summary, setSummary] = useState<ReturnType<typeof summarizeAccount> | null>(null);
  const [supplyOrders, setSupplyOrders] = useState<SupplyOrder[]>([]);

  useEffect(() => {
    if (!student || !activeYear?.id) return;
    let isActive = true;

    async function fetchData(studentId: string, yearId: string) {
      try {
        const [snapshot, orders] = await Promise.all([
          getAccountSnapshot(studentId, yearId),
          apiClient
            .get<SupplyOrder[]>(`/api/supplies/orders?academicSessionId=${yearId}&studentId=${studentId}`)
            .catch(() => [] as SupplyOrder[]),
        ]);
        if (isActive) setSupplyOrders(orders);
        if (isActive && snapshot) {
          setAccount(snapshot);
          setSummary(summarizeAccount(snapshot));
        } else if (isActive) {
          setAccount(null);
          setSummary(null);
          setSupplyOrders([]);
        }
      } catch (e) {
        console.error("Failed to fetch financial account details:", e);
      }
    }
    fetchData(student.id, activeYear.id);
    return () => { isActive = false; };
  }, [student?.id, activeYear?.id, getAccountSnapshot]);

  const studentPayments = account?.payments ?? [];
  const studentAdjustments = account?.adjustments ?? [];
  const studentCharges = account?.charges.filter((charge) => !charge.voidedAt) ?? [];
  const supplyCharges = studentCharges.filter((charge) => charge.category === "STATIONERY" || charge.category === "UNIFORM");
  const displayedCharges = [
    ...studentCharges.filter((charge) => charge.category !== "STATIONERY" && charge.category !== "UNIFORM"),
    ...(["STATIONERY", "UNIFORM"] as const).flatMap((category) => {
      const categoryCharges = studentCharges.filter((charge) => charge.category === category);
      if (categoryCharges.length === 0) return [];
      return [{
        id: `category-${category}`,
        description: category === "STATIONERY" ? "Stationery" : "Uniform",
        category,
        amount: categoryCharges.reduce((total, charge) => total + charge.amount, 0),
        allocatedTotal: categoryCharges.reduce((total, charge) => total + charge.allocatedTotal, 0),
        outstandingAmount: categoryCharges.reduce((total, charge) => total + charge.outstandingAmount, 0),
      }];
    }),
  ];
  const pendingAmount = summary?.outstanding ?? 0;
  const adjustmentBase = studentCharges
    .filter((charge) => adjScope === "ALL" || charge.category === adjScope)
    .reduce((total, charge) => total + charge.amount, 0);

  // ✅ Correct isReadOnly from main
  const isReadOnly = academicYear !== activeYear?.name || isYearClosed(academicYearID);
  const isPaymentReadOnly = academicYear !== activeYear?.name;
  const isClassEditable = student?.status === "Active";

  const assignedClass = orderedClasses.find((c) => c.id === student?.classID);
  const assignedSection = sections.find((s) => s.id === student?.sectionID);

  /* ── Load assignment data; financial generation is an explicit admin action ── */
  useEffect(() => {
    if (student?.classID) loadAllSections();
  }, [student?.classID, loadAllSections]);

  if (!student) return <div className="student-detail-page">Student not found</div>;

  /* ── Status handlers ── */
  const handleDeactivate = () => {
    if (!role || !can(role, "WITHDRAW_STUDENT")) { alert("You do not have permission to perform this action."); return; }
    UpdateStudentStatus(student.id, "Inactive");
    navigate("/students");
  };

  const handleActivate = () => {
    if (!role || !can(role, "WITHDRAW_STUDENT")) { alert("You do not have permission to perform this action."); return; }
    UpdateStudentStatus(student.id, "Active");
    navigate("/students");
  };

  const handleWithdraw = () => {
    if (!role || !can(role, "WITHDRAW_STUDENT")) { alert("You do not have permission to perform this action."); return; }
    const confirmed = window.confirm(
      "This will mark the student as withdrawn. This action cannot be undone. Continue?"
    );
    if (!confirmed) return;
    UpdateStudentStatus(student.id, "Withdrawn");
    navigate("/students");
  };

  /* ── UI helpers ── */
  const initials = getInitials(student.firstName, student.lastName);
  const statusClass =
    student.status === "Active" ? "sd-status-active" :
      student.status === "Withdrawn" ? "sd-status-withdrawn" :
        "sd-status-inactive";

  /* ── Render ── */
  return (
    <div className={`student-detail-page${student.status === "Withdrawn" ? " withdrawn" : ""}`}>

      <button className="back-button" onClick={() => navigate("/students")}>
        ← Back to Students
      </button>

      <div className="sd-card">

        {/* ── Banner ── */}
        <div className="sd-banner">
          <div className="sd-banner-avatar">{initials}</div>
          <div className="sd-banner-info">
            <div className="sd-banner-name">
              {student.firstName} {student.lastName}
            </div>
            <div className="sd-banner-sub">
              {assignedClass
                ? `Class ${assignedClass.ClassName}${assignedSection ? ` · Section ${assignedSection.name}` : ""}`
                : "Class not assigned"}
              {" · "}Smart Kids Academy
            </div>
          </div>
          <div className="sd-banner-status">
            <span className={statusClass}>● {student.status.toUpperCase()}</span>
          </div>
        </div>

        {/* ── Action bar ── */}
        <div className="sd-actions">
          {student.status === "Active" && role && can(role, "WITHDRAW_STUDENT") && (
            <>
              <button className="sd-danger-btn" onClick={handleDeactivate}>Deactivate</button>
              <button className="sd-danger-btn" onClick={handleWithdraw}>Withdraw Student</button>
            </>
          )}
          {student.status === "Inactive" && role && can(role, "WITHDRAW_STUDENT") && (
            <button className="sd-primary-btn" onClick={handleActivate}>Activate</button>
          )}
          <button
            className="sd-secondary-btn"
            onClick={() => printAdmission(student, academicYear)}
          >
            Re-print Admission Form
          </button>
          <button
            className="sd-secondary-btn"
            onClick={() => navigate(`/students/${student.id}/statement`)}
          >
            Print Fee Statement
          </button>
          <button
            className="sd-secondary-btn"
            onClick={() => navigate(`/students/${student.id}/receipts`)}
          >
            Receipt History
          </button>
        </div>

        {/* ── Personal Info ── */}
        <div className="sd-section">
          <div className="sd-section-title">Personal Information</div>
          <div className="sd-detail-grid">

            <div className="sd-detail-item">
              <div className="sd-detail-label">Student ID</div>
              <div className="sd-detail-value" style={{ fontSize: 12, fontFamily: "monospace" }}>
                {student.id}
              </div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Gender</div>
              <div className={`sd-detail-value${!student.gender ? " muted" : ""}`}>
                {student.gender || "—"}
              </div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Date of Birth</div>
              <div className={`sd-detail-value${!student.dateOfBirth ? " muted" : ""}`}>
                {student.dateOfBirth ? student.dateOfBirth.slice(0, 10) : "—"}
              </div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Phone</div>
              <div className={`sd-detail-value${!student.phoneNumber ? " muted" : ""}`}>
                {student.phoneNumber || "—"}
              </div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Admission Date</div>
              <div className={`sd-detail-value${!student.academic?.dateOfAdmission ? " muted" : ""}`}>
                {student.academic?.dateOfAdmission || "—"}
              </div>
            </div>

            {student.address && (
              <div className="sd-detail-item">
                <div className="sd-detail-label">City / State</div>
                <div className="sd-detail-value">
                  {[student.address.city, student.address.state].filter(Boolean).join(", ") || "—"}
                </div>
              </div>
            )}

          </div>
        </div>

        {/* ── Parents ── */}
        <div className="sd-section">
          <div className="sd-section-title">Parents / Guardian</div>
          <div className="sd-detail-grid">

            <div className="sd-detail-item">
              <div className="sd-detail-label">Father's Name</div>
              <div className="sd-detail-value">{student.father?.name || "—"}</div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Father's Phone</div>
              <div className="sd-detail-value">{student.father?.phone || "—"}</div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Father's Occupation</div>
              <div className={`sd-detail-value${!student.father?.occupation ? " muted" : ""}`}>
                {student.father?.occupation || "—"}
              </div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Father's Education</div>
              <div className={`sd-detail-value${!student.father?.education ? " muted" : ""}`}>
                {student.father?.education || "—"}
              </div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Mother's Name</div>
              <div className="sd-detail-value">{student.mother?.name || "—"}</div>
            </div>

            <div className="sd-detail-item">
              <div className="sd-detail-label">Mother's Phone</div>
              <div className="sd-detail-value">{student.mother?.phone || "—"}</div>
            </div>

          </div>
        </div>

        {/* ── Class & Section ── */}
        <div className="sd-section">
          <div className="sd-section-title">Class &amp; Section</div>

          <div style={{ marginBottom: 12, fontSize: 13.5, fontWeight: 700, color: "#0f1c2e" }}>
            Currently:{" "}
            {assignedClass
              ? `Class ${assignedClass.ClassName}${assignedSection
                ? ` · Section ${assignedSection.name}`
                : " · Section not assigned"}`
              : "Not Assigned"}
          </div>

          <div className="assignment-row">
            <select
              disabled={!isClassEditable}
              value={tempClassID}
              onChange={(e) => { setTempClassID(e.target.value); setTempSectionID(""); }}
            >
              <option value="">Select Class</option>
              {orderedClasses.map((cls) => (             // ✅ orderedClasses
                <option key={cls.id} value={cls.id}>Class {cls.ClassName}</option>
              ))}
            </select>

            <select
              value={tempSectionID}
              disabled={!tempClassID}
              onChange={(e) => setTempSectionID(e.target.value)}
            >
              <option value="">Select Section</option>
              {sections
                .filter((s) => s.classID === tempClassID)
                .map((s) => (
                  <option key={s.id} value={s.id}>Section {s.name}</option>
                ))}
            </select>

            <button
              disabled={
                !tempClassID || !tempSectionID || !isClassEditable ||
                !role || !can(role, "ASSIGN_CLASS")
              }
              onClick={() => {
                assignStudenttoSection(student.id, tempClassID, tempSectionID);
                setTempClassID("");
                setTempSectionID("");
              }}
            >
              Assign
            </button>
          </div>

        </div>

        {/* ── Financial Account ── */}
        <div className="sd-section">
          <div className="sd-section-title">
            Financial Account
            <select
              className="sd-year-select"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              style={{ marginLeft: "auto" }}
            >
              {availableYears.map((y, idx) => (
                <option key={`${y}-${idx}`} value={y}>{y}</option>
              ))}
            </select>
          </div>

          {/* Read-only banners */}
          {isYearClosed(academicYearID) && (
            <div className="sd-readonly-banner">
              This academic year is closed — view is read-only.
            </div>
          )}

          {isReadOnly && !isYearClosed(academicYear) && (
            <div className="sd-readonly-banner">
              Viewing a past academic year — read-only.
            </div>
          )}

          {/* Diagnostic: no class assigned */}
          {!student.classID && (
            <div
              className="sd-readonly-banner"
              style={{ borderColor: "#fca5a5", background: "#fef2f2", color: "#b91c1c" }}
            >
              ⚠ Student has no class assigned. Assign a class above — the fee will load automatically.
            </div>
          )}

          {/* Diagnostic: no active fee structure */}
          {student.classID && !getActiveFeeStructure(student.classID, academicYearID) && (
            <div
              className="sd-readonly-banner"
              style={{ borderColor: "#fde68a", background: "#fffbeb", color: "#92400e" }}
            >
              ⚠ No active fee structure for this class and year ({academicYear}).
              Go to Annual Fee Templates → create a template → add components → click Activate.
            </div>
          )}

          {/* Template exists but charges are not available yet */}
          {student.classID && getActiveFeeStructure(student.classID, academicYearID) && !account && (
            <p style={{ color: "#8e9ab5", fontSize: 13, fontStyle: "italic" }}>
              No student charges have been generated for this template yet. An administrator can use “Generate Student Charges” on the Annual Fee Templates page.
            </p>
          )}

          {/* Fee summary */}
          {account && summary && (
            <div className="sd-fee-card">
              <div>
                <div className="sd-fee-item-label">Total Charges</div>
                <div className="sd-fee-item-value">
                  ₹{summary.totalCharges.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="sd-fee-item-label">Adjustments</div>
                <div className="sd-fee-item-value">
                  ₹{summary.adjustments.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="sd-fee-item-label">Net Charges</div>
                <div className="sd-fee-item-value">
                  ₹{summary.netCharges.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="sd-fee-item-label">Paid</div>
                <div className="sd-fee-item-value paid">
                  ₹{summary.paid.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="sd-fee-item-label">Outstanding</div>
                <div className="sd-fee-item-value pending">
                  ₹{summary.outstanding.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="sd-fee-item-label">Status</div>
                <div className={`sd-fee-item-value status-${summary.status.toLowerCase()}`}>
                  {summary.status}
                </div>
              </div>
            </div>
          )}

          {account && (
            <>
              <div className="sd-section-subtitle" style={{ marginTop: 18 }}>Charges by component</div>
              {displayedCharges.length === 0 ? (
                <p style={{ color: "#8e9ab5", fontSize: 13, fontStyle: "italic" }}>
                  No charges recorded for this academic year.
                </p>
              ) : (
                <table className="payments-table">
                  <thead>
                    <tr>
                      <th>Component</th>
                      <th>Category</th>
                      <th>Charge</th>
                      <th>Paid</th>
                      <th>Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedCharges.map((charge) => (
                      <tr key={charge.id}>
                        <td>{charge.description}</td>
                        <td>{charge.category}</td>
                        <td>₹{charge.amount.toLocaleString("en-IN")}</td>
                        <td style={{ color: "#00845a" }}>₹{charge.allocatedTotal.toLocaleString("en-IN")}</td>
                        <td style={{ color: charge.outstandingAmount > 0 ? "#b45309" : "#00845a" }}>
                          ₹{charge.outstandingAmount.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>

        {account && (
          <div className="sd-section">
            <div className="sd-section-title">Stationery &amp; Uniform History</div>
            {supplyCharges.length === 0 && supplyOrders.length === 0 ? (
              <p style={{ color: "#8e9ab5", fontSize: 13, fontStyle: "italic" }}>
                No stationery or uniform items recorded for this academic year.
              </p>
            ) : (
              <>
                {supplyOrders.map((order) => (
                  <div key={order.id} style={{ marginBottom: 14 }}>
                    <div style={{ fontWeight: 700, marginBottom: 6 }}>
                      Order {order.id.slice(0, 8).toUpperCase()} · {order.status}
                    </div>
                    <table className="payments-table">
                      <thead>
                        <tr><th>Item</th><th>Part</th><th>Type</th><th>Size</th><th>Qty</th><th>Unit price</th><th>Total</th></tr>
                      </thead>
                      <tbody>
                        {order.items.map((item) => (
                          <tr key={item.id}>
                            <td>{item.itemName}</td>
                            <td>{item.partName || "—"}</td>
                            <td>{item.itemType}</td>
                            <td>{item.size || "—"}</td>
                            <td>{item.quantity}</td>
                            <td>₹{Number(item.unitPrice).toLocaleString("en-IN")}</td>
                            <td>₹{(Number(item.unitPrice) * item.quantity).toLocaleString("en-IN")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
                {supplyOrders.length === 0 && (
                  <p style={{ color: "#8e9ab5", fontSize: 13, fontStyle: "italic" }}>
                    Supply charges exist, but the original supply order is not available.
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {/* ── Adjustments ── */}
        {account && role && can(role, "ADD_ADJUSTMENT") && (
          <div className="sd-section">
            <div className="sd-section-title">Adjustments</div>

            {studentAdjustments.length === 0 && (
              <p style={{ color: "#8e9ab5", fontSize: 13, fontStyle: "italic", marginBottom: 10 }}>
                No adjustments applied.
              </p>
            )}

            {studentAdjustments.map((a) => (
              <div key={a.id} className="adjustment-row">
                <strong>{a.type}</strong>{" "}
                ({a.amount < 0 ? "-" : "+"}₹{Math.abs(a.amount).toLocaleString("en-IN")})
                <br />
                <small>{a.reason} — Approved by {a.approvedBy}</small>
              </div>
            ))}

            <div className="adjustment-form">
              <h4>Add Adjustment</h4>
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as any)}>
                <option value="DISCOUNT">Discount</option>
                <option value="CONCESSION">Concession</option>
                <option value="WAIVER">Waiver</option>
                <option value="EXTRA">Extra</option>
                <option value="LATE_FEE">Late Fee</option>
              </select>
              <select value={adjScope} onChange={(e) => setAdjScope(e.target.value as typeof adjScope)}>
                <option value="TUITION">Tuition only</option>
                <option value="STATIONERY">Stationery only</option>
                <option value="UNIFORM">Uniform only</option>
                <option value="TRIP">Trip only</option>
                <option value="OTHER">Other only</option>
                <option value="ALL">All components</option>
              </select>
              <select
                value={adjUnit}
                disabled={adjType === "EXTRA" || adjType === "LATE_FEE"}
                onChange={(e) => setAdjUnit(e.target.value as typeof adjUnit)}
              >
                <option value="PERCENT">Percentage</option>
                <option value="FIXED">Fixed amount</option>
              </select>
              <input
                type="number"
                min="0"
                max={adjUnit === "PERCENT" ? 100 : undefined}
                placeholder={adjUnit === "PERCENT" ? "Discount %" : "Amount"}
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
              />
              {adjUnit === "PERCENT" && (
                <small style={{ color: "#5f6f89" }}>
                  Base ₹{adjustmentBase.toLocaleString("en-IN")} · Applies ₹{((adjustmentBase * Number(adjAmount || 0)) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                </small>
              )}
              <input
                type="text"
                placeholder="Reason"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
              />
              <button
                disabled={!adjAmount || !adjReason || isReadOnly}
                onClick={async () => {
                  const raw = Number(adjAmount);
                  if (!raw || raw <= 0) return;
                  if (adjUnit === "PERCENT" && raw > 100) {
                    alert("Percentage must be between 0 and 100.");
                    return;
                  }
                  if (!adjustmentBase) {
                    alert("There are no charges in the selected component.");
                    return;
                  }
                  const calculated = adjUnit === "PERCENT" ? (adjustmentBase * raw) / 100 : raw;
                  const signed =
                    adjType === "EXTRA" || adjType === "LATE_FEE"
                      ? Math.abs(calculated)
                      : -Math.abs(calculated);
                  try {
                    await addAdjustment({
                    studentId: student.id,
                    academicSessionId: academicYearID,
                    type: adjType as any,
                    amount: signed,
                    reason: adjReason,
                    category: adjScope === "ALL" ? undefined : adjScope,
                    approvedBy: name || "Admin",            // ✅ name from useAuth
                    });
                    const refreshed = await refreshAccountSnapshot(student.id, academicYearID);
                    if (refreshed) {
                      setAccount(refreshed);
                      setSummary(summarizeAccount(refreshed));
                    }
                    setAdjAmount("");
                    setAdjReason("");
                    setAdjType("DISCOUNT");
                    setAdjScope("TUITION");
                    setAdjUnit("PERCENT");
                  } catch (error: any) {
                    alert(error?.message || "Failed to apply adjustment");
                  }
                }}
              >
                Apply Adjustment
              </button>
            </div>
          </div>
        )}

        {/* ── Payments ── */}
        <div className="sd-section">
          <div className="sd-section-title">Payments</div>

          {account && studentPayments.length === 0 && (
            <p style={{ color: "#8e9ab5", fontSize: 13, fontStyle: "italic", marginBottom: 10 }}>
              No payments yet.
            </p>
          )}

          {account && studentPayments.length > 0 && (
            <table className="payments-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Mode</th>
                  <th>Components</th>
                  <th>Reference</th>
                  <th>Collected By</th>
                  <th>Receipt</th>
                </tr>
              </thead>
              <tbody>
                {studentPayments.map((p) => (
                  <tr key={p.id}>
                    <td>{new Date(p.receivedAt).toLocaleDateString("en-IN")}</td>
                    <td style={{ fontWeight: 700, color: "#00845a" }}>
                      ₹{p.amount.toLocaleString("en-IN")}
                    </td>
                    <td>{p.mode}</td>
                    <td>
                      {p.allocations.length > 0
                        ? p.allocations.map((allocation) => `${allocation.description} (${allocation.category}) ₹${allocation.amount.toLocaleString("en-IN")}`).join(" · ")
                        : "—"}
                    </td>
                    <td>{p.reference || "—"}</td>
                    <td>{p.collectedBy}</td>
                    <td>
                      <button
                        className="link-btn"
                        onClick={() => navigate(`/receipts/${p.id}`)}
                      >
                        View Receipt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {account && pendingAmount > 0 && role && can(role, "ADD_PAYMENT") && (
            <div className="payment-form">
              <h4>Add Payment</h4>
              <input
                type="number"
                placeholder="Amount"
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
              />
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as any)}
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK">Bank</option>
                <option value="CARD">Card</option>
                <option value="CHEQUE">Cheque</option>
              </select>
              <input
                type="text"
                placeholder="Reference"
                disabled={paymentMode === "CASH"}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
              {isYearClosed(academicYearID) && (
                <p className="warning">
                  This payment will be recorded as a late settlement.
                </p>
              )}
              <button
                disabled={
                  isPaymentReadOnly ||
                  !paymentAmount ||
                  Number(paymentAmount) <= 0 ||
                  Number(paymentAmount) > pendingAmount
                }
                onClick={() => {
                  void recordPayment({
                    studentId: student.id,
                    academicSessionId: academicYearID,
                    amount: Number(paymentAmount),
                    mode: paymentMode as any,
                    reference: reference || undefined,
                    collectedBy: name || "Admin",
                  }).then(async () => {
                    const refreshed = await refreshAccountSnapshot(student.id, academicYearID);
                    if (refreshed) {
                      setAccount(refreshed);
                      setSummary(summarizeAccount(refreshed));
                    }
                  });
                  setPaymentAmount("");
                  setReference("");
                }}
              >
                Add Payment
              </button>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

export default StudentDetails;
