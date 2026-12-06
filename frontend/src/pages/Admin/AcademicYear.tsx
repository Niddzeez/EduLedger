import { useState } from "react";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { useAuth } from "../../context/AuthContext";
import { can } from "../../auth/permissions";
import { Navigate } from "react-router-dom";

function AcademicYearAdmin() {
  const { academicYears, activeYear, closeYear, createAcademicYear, isYearClosed } = useAcademicYear();
  const { role } = useAuth();
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!role || !can(role, "CLOSE_ACADEMIC_YEAR")) return <Navigate to="/students" replace />;

  const handleClose = async () => {
    if (!activeYear || !window.confirm(`Close academic year ${activeYear.name}? Outstanding balances for active students will carry forward; students who left with dues will be marked accordingly.`)) return;
    try {
      await closeYear(activeYear.id);
      setMessage(`Academic year ${activeYear.name} closed successfully.`);
      setError(null);
    } catch (err: any) {
      setError(err.message || "Unable to close academic year");
    }
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await createAcademicYear({ name: name.trim(), startDate, endDate });
      setMessage(`Academic year ${name} created.`);
      setName(""); setStartDate(""); setEndDate(""); setError(null);
    } catch (err: any) {
      setError(err.message || "Unable to create academic year");
    }
  };

  return <div style={{ padding: 24, maxWidth: 1000 }}>
    <h2>Academic Year Management</h2>
    <p style={{ color: "#64748b" }}>Create future sessions, review their state, and close a year only after the carry-forward and leaver process is ready.</p>
    {message && <p style={{ color: "#047857" }}>{message}</p>}
    {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
    <section style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 20, marginBottom: 24 }}>
      <h3>Sessions</h3>
      {academicYears.map((year) => <div key={year.id} style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}><span><strong>{year.name}</strong> · {year.startDate} to {year.endDate}</span><span>{year.isClosed ? "CLOSED" : "OPEN"}{year.isPromotionLocked ? " · PROMOTION LOCKED" : ""}</span></div>)}
    </section>
    <section style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 20, marginBottom: 24 }}>
      <h3>Create academic year</h3>
      <form onSubmit={(event) => void handleCreate(event)} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <input required placeholder="2029-2030" value={name} onChange={(event) => setName(event.target.value)} />
        <label>Start <input required type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
        <label>End <input required type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
        <button type="submit">Create year</button>
      </form>
    </section>
    <section style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 20 }}>
      <h3>Close selected year</h3>
      <p><strong>Selected:</strong> {activeYear?.name || "—"}</p>
      <button className="danger-btn" disabled={!activeYear || isYearClosed(activeYear.id)} onClick={() => void handleClose}>{activeYear && isYearClosed(activeYear.id) ? "Academic Year Closed" : "Close Academic Year"}</button>
      {activeYear && isYearClosed(activeYear.id) && <p style={{ color: "#b91c1c" }}>This year is read-only. Its remaining balances have been processed by the backend close operation.</p>}
    </section>
  </div>;
}

export default AcademicYearAdmin;
