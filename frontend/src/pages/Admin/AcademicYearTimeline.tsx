import { useAcademicYear } from "../../context/AcademicYearContext";
import "./AcademicYearTimeline.css";

function AcademicYearTimeline() {
  const {
    academicYears,
    activeYear,
    isPromotionLocked,
  } = useAcademicYear();

  // Defensive guard (important)
  if (!academicYears || academicYears.length === 0) {
    return (
      <section className="settings-section">
        <h2>Academic Year Timeline</h2>
        <p className="settings-description">
          No academic year history available yet.
        </p>
      </section>
    );
  }

  return (
    <section className="settings-section">
      <h2>Academic Year Timeline</h2>
      <p className="settings-description">
        Historical overview of academic years, promotions, and closures.
      </p>

      <div className="timeline">
        {academicYears.map((year) => {
          const isCurrent = year.id === activeYear?.id;
          const promotionLocked = isPromotionLocked(year.id);

          return (
            <div
              key={year.id}
              className={`timeline-item ${
                isCurrent ? "current" : ""
              }`}
            >
              {/* ===== Header ===== */}
              <div className="timeline-header">
                <span className="timeline-year">
                  {year.name}
                </span>

                <span
                  className={`timeline-status ${
                    year.isClosed
                      ? "closed"
                      : "open"
                  }`}
                >
                  {year.isClosed ? "CLOSED" : "OPEN"}
                </span>
              </div>

              {/* ===== Details ===== */}
              <div className="timeline-body">
                {/* Closure info */}
                {year.isClosed && (
                  <p>
                    <strong>Session:</strong> Closed for new charges
                  </p>
                )}

                {/* Promotion status */}
                {promotionLocked ? (
                  <>
                    <p>
                      <strong>Promotion:</strong>{" "}
                      Completed
                    </p>

                    <p className="timeline-muted">
                      Promotion is locked for this session.
                    </p>
                  </>
                ) : (
                  <p>
                    <strong>Promotion:</strong>{" "}
                    Pending
                  </p>
                )}

                {/* Current year badge */}
                {isCurrent && (
                  <span className="timeline-badge">
                    Current Academic Year
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default AcademicYearTimeline;
