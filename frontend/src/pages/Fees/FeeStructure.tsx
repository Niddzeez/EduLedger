import { useEffect, useState } from "react";
import { useClasses } from "../../context/ClassContext";
import { useFeeStructures } from "../../context/FeeStructureContext";
import { useAuth } from "../../context/AuthContext";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { can } from "../../auth/permissions";
import { printReport } from "../Reports/Utils/PrintUtils";
import "./FeeStructure.css";
import { apiClient } from "../../services/apiClient";

type ComponentDraft = {
  name: string;
  amount: string;
  mandatory: boolean;
};

const ICON_CLASSES = [
  "fs-icon-1", "fs-icon-2", "fs-icon-3",
  "fs-icon-4", "fs-icon-5", "fs-icon-6",
];

function classAbbr(name: string): string {
  const n = name.trim().toUpperCase();
  if (n.length <= 3) return n;
  const words = n.split(" ");
  if (words.length >= 2) return words.map((w) => w[0]).join("").slice(0, 3);
  return n.slice(0, 3);
}

function FeeStructures() {
  const { classes } = useClasses();
  const { academicYears } = useAcademicYear();
  const {
    feeStructures,
    createFeeStructure,
    addFeeComponent,
    removeFeeComponent,
    activateFeeStructure,
    deleteFeeStructure,   // ✅ added
    generateCharges,
    loadFeeStructures,   // ✅ added for refreshing after actions
  } = useFeeStructures();
  const { role } = useAuth();

  /* ── Create-bar state ── */
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedAcademicSessionId, setAcademicSessionId] = useState(
    academicYears[0]?.id ?? ""
  );
  const [isCreating, setIsCreating] = useState(false);
  /* ── Expanded card ── */
  const [expandedId, setExpandedId] = useState<string | null>(null);

  /* ── Per-structure component drafts ── */
  const [componentDrafts, setComponentDrafts] = useState
    <Record<string, ComponentDraft>
    >({});

  const getDraft = (fsId: string): ComponentDraft =>
    componentDrafts[fsId] ?? { name: "", amount: "", mandatory: true };

  const updateDraft = (fsId: string, updates: Partial<ComponentDraft>) => {
    setComponentDrafts((prev) => ({
      ...prev,
      [fsId]: { ...getDraft(fsId), ...updates },
    }));
  };

  const resetDraft = (fsId: string) => {
    setComponentDrafts((prev) => ({
      ...prev,
      [fsId]: { name: "", amount: "", mandatory: true },
    }));
  };

  const filteredStructures = feeStructures.filter(
  fs =>
    fs.classId === selectedClass &&
    fs.academicSessionId === selectedAcademicSessionId
);

  /* ── Activate with permission guard ── */
  const handleActivate = (feeStructureId: string) => {
    if (!role || !can(role, "VIEW_REPORTS")) {
      alert("You do not have permission to activate fee structures.");
      return;
    }
    const confirmed = window.confirm(
      "Activating this annual template will affect future charges generated for students in this class and year. Existing charges will not be rewritten.\n\nDo you want to continue?"
    );
    if (!confirmed) return;
    activateFeeStructure(feeStructureId);
  };

  /* ── Delete with permission guard ── */
  const handleDelete = (feeStructureId: string) => {
    if (!role || !can(role, "VIEW_REPORTS")) {
      alert("You do not have permission to delete fee structures.");
      return;
    }
    const confirmed = window.confirm(
      "Delete this draft fee structure? This cannot be undone."
    );
    if (!confirmed) return;
    deleteFeeStructure(feeStructureId);
  };

  const handleGenerateCharges = async (feeStructureId: string) => {
    if (!role || !can(role, "VIEW_REPORTS")) {
      alert("You do not have permission to generate student charges.");
      return;
    }
    try {
      const result = await generateCharges(feeStructureId);
      alert(`Generated ${result.createdCount} charges for ${result.studentCount} students. ${result.skippedCount} students were already set up.`);
    } catch (err: any) {
      alert(err.message || "Charge generation failed");
    }
  };

  /* ── Print a single card ── */
  const handlePrint = (fsId: string) => {
    const fs = feeStructures.find((f) => f.id === fsId);
    if (!fs) return;

    const cls = classes.find((c) => c.id === fs.classId);
    const clsName = cls ? `Class ${cls.ClassName}` : "Unknown Class";
    const yearName = academicYears.find((y) => y.id === fs.academicSessionId)?.name ?? "-";
    const total = fs.components.reduce((s, c) => s + c.amount, 0);

    printReport({
      title: `Fee Structure — ${clsName}`,
      meta: {
        academicYear: yearName,
        reportType: "STATEMENT",
        granularity: "YEARLY",
        periodLabel: yearName,
      },
      sections: [
        {
          title: `${clsName} · ${yearName} · ${fs.status}`,
          headers: ["Component", "Type", "Amount"],
          rows: fs.components.map((c) => ({
            columns: [
              c.name,
              c.mandatory ? "Mandatory" : "Optional",
              `₹${c.amount.toLocaleString("en-IN")}`,
            ],
          })),
        },
        {
          title: "Summary",
          headers: ["Metric", "Value"],
          rows: [
            { columns: ["Total Fee", `₹${total.toLocaleString("en-IN")}`] },
            { columns: ["Status", fs.status] },
            { columns: ["Components", String(fs.components.length)] },
          ],
        },
      ],
    });
  };

  useEffect(() => {
    if (!selectedAcademicSessionId && academicYears.length > 0) {
      const preferred = academicYears.find((year) => !year.isClosed) ?? academicYears[0];
      setAcademicSessionId(preferred.id);
    }
    if(selectedAcademicSessionId){
      loadFeeStructures(selectedAcademicSessionId);
    }

    if(classes.length > 0 && !selectedClass){
      setSelectedClass(classes[0].id);
    }
  }, [selectedAcademicSessionId, academicYears, classes]);

  return (
    <div className="fs-page">

      {/* ── Page header ── */}
      <div className="fs-page-header">
        <div>
          <h1 className="fs-page-title">Annual Fee Templates</h1>
          <p className="fs-page-sub">Define the charge template for each class and academic year</p>
        </div>
      </div>
      <div className="fs-empty" style={{ marginBottom: 16 }}>
        Templates define future student charges. They do not replace existing charges, payments, adjustments, or carry-forwards.
      </div>
      <button
        className="fs-create-btn"
        onClick={async () => {
          const confirmed = window.confirm(
            "This will clone fee structures from current year to next year.\n\nContinue?"
          );
          if (!confirmed) return;

          try {

            const currentYear = academicYears.find(
              (y) => typeof y !== "string" && !y.isClosed
            );

            const nextYear = academicYears.find(
              (y) =>
                typeof y !== "string" &&
                currentYear &&
                new Date(y.startDate) > new Date(currentYear.startDate)
            );
            if (!currentYear || !nextYear) {
              alert("Current or next academic year not found");
              return;
            }

            if (!nextYear) {
              alert("Next academic year not found");
              return;
            }

            await apiClient.post("/api/fee-structures/clone", {
              fromSessionId: currentYear?.id,
              toSessionId: nextYear.id,
            });

            alert("Fee structures cloned successfully");

          } catch (err: any) {
            alert(err.message || "Cloning failed");
          }
        }}
      >
        Clone to Next Year
      </button>

      {/* ── Create bar ── */}
      <div className="fs-create-bar">

        <div className="fs-create-group">
          <span className="fs-create-label">Class</span>
          <select
            className="fs-create-select"
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
          >
            <option value="">Select Class</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                Class {cls.ClassName}
              </option>
            ))}
          </select>
        </div>

        <div className="fs-create-group">
          <span className="fs-create-label">Academic Year</span>
          <select
            className="fs-create-select"
            value={selectedAcademicSessionId}
            onChange={(e) => setAcademicSessionId(e.target.value)}
          >
            {academicYears.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
              </option>
            ))}
          </select>
        </div>

        <button
          className="fs-create-btn"
          disabled={!selectedClass || !selectedAcademicSessionId || isCreating}
          onClick={async () => {
            if (isCreating) return;

            setIsCreating(true);

            try {
              await createFeeStructure(selectedClass, selectedAcademicSessionId);
              await loadFeeStructures(selectedAcademicSessionId);  // Refresh list after creation
              setExpandedId(null);
            } catch (err) {
              console.error("Error creating fee structure:", err);
            } finally {
              setIsCreating(false);
            }
          }}
        >
          {isCreating ? "Creating..." : "Create Draft"}
        </button>

      </div>

      {/* ── Fee structure accordion cards ── */}
      {filteredStructures.length === 0 ? (
        <div className="fs-empty">
          No fee structures yet. Select a class and academic year above to
          create one.
        </div>
      ) : (
        filteredStructures.map((fs, idx) => {
          const cls = classes.find((c) => c.id === fs.classId);
          const clsName = cls ? `Class ${cls.ClassName}` : "Unknown Class";
          const abbr = cls ? classAbbr(cls.ClassName) : "?";
          const total = fs.components.reduce((s, c) => s + c.amount, 0);
          const draft = getDraft(fs.id);
          const isOpen = expandedId === fs.id;
          const iconCls = ICON_CLASSES[idx % ICON_CLASSES.length];
          const yearName =
            academicYears.find((y) => y.id === fs.academicSessionId)?.name ?? "-";

          return (
            <div key={fs.id} className="fs-card">

              {/* ── Card top (always visible, click to expand) ── */}
              <div
                className="fs-card-top"
                onClick={() => setExpandedId(isOpen ? null : fs.id)}
              >
                <div className={`fs-class-icon ${iconCls}`}>{abbr}</div>

                <div className="fs-card-info">
                  <div className="fs-card-name">{clsName}</div>
                  <div className="fs-card-meta">
                    {yearName} · {fs.components.length} component
                    {fs.components.length !== 1 ? "s" : ""}
                  </div>
                </div>

                <div className="fs-card-total">
                  ₹{total.toLocaleString("en-IN")}
                </div>

                {fs.status === "DRAFT" ? (
                  <span className="fs-badge-draft">DRAFT</span>
                ) : (
                  <span className="fs-badge-active">ACTIVE</span>
                )}

                <span className={`fs-chevron${isOpen ? " open" : ""}`}>▼</span>
              </div>

              {/* ── Card body (expanded) ── */}
              {isOpen && (
                <div className="fs-card-body">

                  {fs.components.length === 0 ? (
                    <div className="fs-no-components">
                      No components added yet. Add one below.
                    </div>
                  ) : (
                    fs.components.map((c) => (
                      <div key={c.id} className="fs-comp-row">
                        <div className="fs-comp-name">{c.name}</div>
                        {c.mandatory ? (
                          <span className="fs-comp-badge-mandatory">Mandatory</span>
                        ) : (
                          <span className="fs-comp-badge-optional">Optional</span>
                        )}
                        <div className="fs-comp-amount">
                          ₹{c.amount.toLocaleString("en-IN")}
                        </div>
                        {fs.status === "DRAFT" && (
                          <button
                            className="fs-comp-del"
                            onClick={() => removeFeeComponent(fs.id, c.id)}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))
                  )}

                  {/* Add component — draft only */}
                  {fs.status === "DRAFT" && (
                    <div className="fs-add-row">
                      <input
                        className="fs-add-input fs-add-name"
                        type="text"
                        placeholder="Component name"
                        value={draft.name}
                        onChange={(e) =>
                          updateDraft(fs.id, { name: e.target.value })
                        }
                      />
                      <input
                        className="fs-add-input fs-add-amount"
                        type="number"
                        placeholder="₹ Amount"
                        value={draft.amount}
                        onChange={(e) =>
                          updateDraft(fs.id, { amount: e.target.value })
                        }
                      />
                      <label className="fs-add-check">
                        <input
                          type="checkbox"
                          checked={draft.mandatory}
                          onChange={(e) =>
                            updateDraft(fs.id, { mandatory: e.target.checked })
                          }
                        />
                        Mandatory
                      </label>
                      <button
                        className="fs-add-comp-btn"
                        disabled={!draft.name || !draft.amount}
                        onClick={() => {
                          addFeeComponent(fs.id, {
                            name: draft.name,
                            amount: Number(draft.amount),
                            mandatory: draft.mandatory,
                          });
                          resetDraft(fs.id);
                        }}
                      >
                        + Add
                      </button>
                    </div>
                  )}

                  {/* Action buttons */}
                  <div className="fs-card-actions">
                    <button
                      className="fs-print-btn"
                      onClick={() => handlePrint(fs.id)}
                    >
                      🖨 Print Template
                    </button>

                    {fs.status === "DRAFT" &&
                      role &&
                      can(role, "VIEW_REPORTS") && (
                        <button
                          className="fs-activate-btn"
                          disabled={fs.components.length === 0}
                          onClick={() => handleActivate(fs.id)}
                        >
                          ✓ Activate Fee Structure
                        </button>
                      )}

                    {fs.status === "ACTIVE" &&
                      role &&
                      can(role, "VIEW_REPORTS") && (
                        <button
                          className="fs-activate-btn"
                          onClick={() => handleGenerateCharges(fs.id)}
                        >
                          Generate Student Charges
                        </button>
                      )}

                    {/* ✅ Delete — DRAFT only */}
                    {fs.status === "DRAFT" &&
                      role &&
                      can(role, "VIEW_REPORTS") && (
                        <button
                          className="fs-comp-del"
                          style={{ width: "auto", padding: "0 14px", fontSize: "13px" }}
                          onClick={() => handleDelete(fs.id)}
                        >
                          🗑 Delete Draft
                        </button>
                      )}
                  </div>

                </div>
              )}

            </div>
          );
        })
      )}
    </div>
  );
}

export default FeeStructures;
