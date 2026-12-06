import { useCallback, useEffect, useState } from "react";
import { apiClient } from "../../services/apiClient";

type Activity = {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string;
  performedBy: string;
  performedByName?: string;
  studentName?: string;
  className?: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

type ConsistencyReport = {
  status: "OK" | "ISSUES_FOUND";
  totalLedgersChecked: number;
  issues: Record<string, unknown[]>;
};

type ReconciliationReport = {
  totalLedgers: number;
  reconciledCount: number;
  orphanedCount: number;
  orphanedStudentIds: string[];
};

type Tab = "activity" | "consistency" | "reconciliation";

function SystemOperations() {
  const [tab, setTab] = useState<Tab>("activity");
  const [activities, setActivities] = useState<Activity[]>([]);
  const [consistency, setConsistency] = useState<ConsistencyReport | null>(null);
  const [reconciliation, setReconciliation] = useState<ReconciliationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selectedTab: Tab) => {
    try {
      setLoading(true);
      setError(null);
      if (selectedTab === "activity") {
        setActivities(await apiClient.get<Activity[]>("/api/system/activity?limit=100"));
      } else if (selectedTab === "consistency") {
        setConsistency(await apiClient.get<ConsistencyReport>("/api/system/finance-consistency-check"));
      } else {
        setReconciliation(await apiClient.get<ReconciliationReport>("/api/system/reconciliation"));
      }
    } catch (err: any) {
      setError(err.message || "Failed to load system operation");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(tab); }, [load, tab]);

  const issueCount = consistency
    ? Object.values(consistency.issues).reduce((sum, items) => sum + items.length, 0)
    : 0;

  return (
    <div className="page-container" style={{ maxWidth: 1200 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center" }}>
        <div>
          <h1>System Operations</h1>
          <p>Audit activity and inspect database/finance integrity.</p>
        </div>
        <button onClick={() => void load(tab)} disabled={loading}>
          {loading ? "Running…" : "Refresh"}
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "20px 0" }}>
        {([
          ["activity", "Activity Log"],
          ["consistency", "Finance Consistency"],
          ["reconciliation", "Mongo/Postgres Reconciliation"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            style={{ fontWeight: tab === value ? 700 : 400 }}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}

      {tab === "activity" && (
        <table className="summary-table">
          <thead><tr><th>Time</th><th>Event</th><th>Entity</th><th>Performed by</th><th>Context</th></tr></thead>
          <tbody>
            {activities.map((activity) => (
              <tr key={activity.id}>
                <td>{new Date(activity.createdAt).toLocaleString("en-IN")}</td>
                <td>{activity.eventType.replaceAll("_", " ")}</td>
                <td>{activity.entityType}<br /><small>{activity.entityId}</small></td>
                <td>{activity.performedByName || activity.performedBy}</td>
                <td>{[activity.studentName, activity.className].filter(Boolean).join(" · ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {tab === "consistency" && consistency && (
        <>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
            <div className="settings-card"><strong>Status</strong><br />{consistency.status}</div>
            <div className="settings-card"><strong>Legacy ledgers checked</strong><br />{consistency.totalLedgersChecked}</div>
            <div className="settings-card"><strong>Issues found</strong><br />{issueCount}</div>
          </div>
          {Object.entries(consistency.issues).map(([name, items]) => (
            <details key={name} open={items.length > 0} style={{ marginBottom: 10 }}>
              <summary>{name.replaceAll(/([A-Z])/g, " $1")} ({items.length})</summary>
              {items.length > 0 && <pre style={{ overflow: "auto", padding: 12 }}>{JSON.stringify(items, null, 2)}</pre>}
            </details>
          ))}
        </>
      )}

      {tab === "reconciliation" && reconciliation && (
        <>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
            <div className="settings-card"><strong>Legacy ledgers</strong><br />{reconciliation.totalLedgers}</div>
            <div className="settings-card"><strong>Reconciled</strong><br />{reconciliation.reconciledCount}</div>
            <div className="settings-card"><strong>Orphaned students</strong><br />{reconciliation.orphanedCount}</div>
          </div>
          {reconciliation.orphanedStudentIds.length > 0 && (
            <pre style={{ overflow: "auto", padding: 12 }}>{reconciliation.orphanedStudentIds.join("\n")}</pre>
          )}
          {reconciliation.orphanedStudentIds.length === 0 && <p>No orphaned legacy finance identities found.</p>}
        </>
      )}
    </div>
  );
}

export default SystemOperations;
