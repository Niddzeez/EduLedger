import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiClient } from "../../services/apiClient";
import { useStudents } from "../../context/StudentContext";
import type { FinancialPayment } from "../../types/Finance";

function ReceiptHistory() {
    const { id } = useParams<{ id: string }>();
    const { students } = useStudents();
    const student = students.find((item) => item.id === id);
    const [payments, setPayments] = useState<FinancialPayment[]>([]);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!id) return;
        apiClient.get<FinancialPayment[]>(`/api/financial-accounts/${id}/receipts`)
            .then(setPayments)
            .catch((err: any) => setError(err.message || "Unable to load receipt history"));
    }, [id]);

    if (!student) return <p style={{ padding: 24 }}>Student not found.</p>;
    return <div style={{ padding: 24 }}>
        <p><Link to={`/students/${student.id}`}>← Back to student</Link></p>
        <h1>Receipt History</h1>
        <p>{student.firstName} {student.lastName}</p>
        {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
        {payments.length === 0 && !error && <p>No normalized payments recorded for this student.</p>}
        {payments.length > 0 && <table style={{ width: "100%", borderCollapse: "collapse" }}><thead><tr><th style={{ textAlign: "left" }}>Transaction</th><th style={{ textAlign: "left" }}>Date</th><th style={{ textAlign: "left" }}>Mode</th><th style={{ textAlign: "left" }}>Components</th><th style={{ textAlign: "right" }}>Amount</th><th /></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td>{payment.id.slice(0, 8).toUpperCase()}</td><td>{new Date(payment.receivedAt).toLocaleString()}</td><td>{payment.mode}</td><td>{payment.allocations.length > 0 ? payment.allocations.map((allocation) => `${allocation.description} (${allocation.category}) ₹${allocation.amount.toLocaleString("en-IN")}`).join(" · ") : "—"}</td><td style={{ textAlign: "right" }}>₹{payment.amount.toLocaleString("en-IN")}</td><td style={{ textAlign: "right" }}><Link to={`/receipts/${payment.id}`}>View / print</Link></td></tr>)}</tbody></table>}
    </div>;
}

export default ReceiptHistory;
