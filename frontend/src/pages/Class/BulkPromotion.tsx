import { useState } from "react";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { apiClient } from "../../services/apiClient";
import "./BulkPromotion.css";

type PromotionResult = {
  promotedCount: number;
  graduatedCount: number;
  nextAcademicSessionId?: string;
};

function BulkPromotion() {
  const { activeYear, isPromotionLocked } = useAcademicYear();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PromotionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePromotion = async () => {
    if (!activeYear?.id || isPromotionLocked(activeYear.id) || running) return;
    if (!window.confirm(
      `Run promotion for ${activeYear.name}? This updates student class assignments, creates next-year normalized charges, and locks promotion for this session.`
    )) return;

    try {
      setRunning(true);
      setError(null);
      const response = await apiClient.post<PromotionResult>(
        `/api/academic-years/${activeYear.id}/run-promotion`
      );
      setResult(response);
    } catch (err: any) {
      setError(err.message || "Promotion failed");
    } finally {
      setRunning(false);
    }
  };

  const locked = Boolean(activeYear?.id && isPromotionLocked(activeYear.id));

  return (
    <div className="page-container">
      <h1>Bulk Promotion</h1>
      <p>
        Promotion is executed by the backend as one controlled operation. It updates
        class assignments and creates next-year normalized financial charges.
      </p>

      <button
        className="danger"
        onClick={handlePromotion}
        disabled={!activeYear?.id || locked || running}
      >
        {running ? "Running promotion…" : "Promote All Eligible Students"}
      </button>

      {locked && <p className="note">Promotion is already locked for this academic year.</p>}
      {error && <p className="error">{error}</p>}
      {result && (
        <p className="note">
          Promoted {result.promotedCount} students and graduated {result.graduatedCount} students.
        </p>
      )}
    </div>
  );
}

export default BulkPromotion;
