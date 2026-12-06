import { useEffect, useState } from "react";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { apiClient } from "../../services/apiClient";
import "../../styles/classFeeSummary.css";

type ClassSummaryRow = {
  classId: string;
  className: string;
  students: number;
  totalFee: number;
  collected: number;
  pending: number;
};

function ClassFeeSummary() {
  const { academicYears, activeYear } = useAcademicYear();
  const [rows, setRows] = useState<ClassSummaryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeYear?.id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiClient
      .get<ClassSummaryRow[]>(
        `/api/financial-reports/class-summary?academicSessionId=${activeYear.id}`
      )
      .then((data) => {
        if (!cancelled) setRows(data);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message || "Failed to load class summary");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeYear?.id]);

  const grandTotal = rows.reduce(
    (acc, row) => ({
      students: acc.students + row.students,
      totalFee: acc.totalFee + row.totalFee,
      collected: acc.collected + row.collected,
      pending: acc.pending + row.pending,
    }),
    { students: 0, totalFee: 0, collected: 0, pending: 0 }
  );

  return (
    <div className="page-container">
      <h1>Class-wise Financial Summary</h1>
      <p>Normalized charges, allocations, adjustments, and carry-forwards for the selected academic year.</p>

      <div className="form-row">
        <select value={activeYear?.id ?? ""} disabled>
          {academicYears.map((year) => (
            <option key={year.id} value={year.id}>{year.name}</option>
          ))}
        </select>
      </div>

      {loading && <p>Loading class summary…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !error && (
        <table className="summary-table">
          <thead>
            <tr>
              <th>Class</th>
              <th>Students</th>
              <th>Total Charges</th>
              <th>Collected</th>
              <th>Outstanding</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.classId}>
                <td>{row.className === "Unknown Class" ? row.className : `Class ${row.className}`}</td>
                <td>{row.students}</td>
                <td>₹{row.totalFee.toLocaleString("en-IN")}</td>
                <td>₹{row.collected.toLocaleString("en-IN")}</td>
                <td className={row.pending > 0 ? "pending" : ""}>₹{row.pending.toLocaleString("en-IN")}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>Total</th>
              <th>{grandTotal.students}</th>
              <th>₹{grandTotal.totalFee.toLocaleString("en-IN")}</th>
              <th>₹{grandTotal.collected.toLocaleString("en-IN")}</th>
              <th className="pending">₹{grandTotal.pending.toLocaleString("en-IN")}</th>
            </tr>
          </tfoot>
        </table>
      )}
    </div>
  );
}

export default ClassFeeSummary;
