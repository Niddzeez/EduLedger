import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { apiClient } from "../../services/apiClient";
import { printReport } from "../Reports/Utils/PrintUtils";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { useStudents } from "../../context/StudentContext";
import { useClasses } from "../../context/ClassContext";
import type { FinancialPayment } from "../../types/Finance";

function PaymentReceipt() {
  const { paymentId } = useParams<{ paymentId: string }>();
  const { activeYear } = useAcademicYear();
  const { students } = useStudents();
  const { classes } = useClasses();
  const [payment, setPayment] = useState<FinancialPayment | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!paymentId) return;
    apiClient.get<FinancialPayment>(`/api/financial-accounts/receipts/${paymentId}`)
      .then(setPayment)
      .catch((err: any) => setError(err.message || "Failed to load receipt"));
  }, [paymentId]);

  if (error) return <p style={{ padding: 20, color: "red" }}>{error}</p>;
  if (!payment) return <p style={{ padding: 20 }}>Loading receipt...</p>;
  const student = students.find((item) => item.id === payment.studentId);
  const cls = classes.find((item) => item.id === student?.classID);
  const receiptNumber = payment.id.slice(0, 8).toUpperCase();
  const studentName = student ? `${student.firstName} ${student.lastName}` : payment.studentId;
  const allocationRows = payment.allocations.length > 0
    ? payment.allocations.map((allocation) => ({
      columns: [allocation.description, allocation.category, `₹${allocation.amount.toLocaleString("en-IN")}`],
    }))
    : [{ columns: ["Fee payment", "-", `₹${payment.amount.toLocaleString("en-IN")}`] }];
  const handlePrint = () => printReport({
    title: `Receipt_${receiptNumber}`,
    meta: { studentName, academicYear: activeYear?.name || "Unknown Year", reportType: "PAYMENT_RECEIPT", granularity: "DAILY", periodLabel: new Date(payment.receivedAt).toLocaleDateString() },
    sections: [
      { title: "Receipt Details", headers: ["Field", "Value"], rows: [
        { columns: ["Receipt No", receiptNumber] },
        { columns: ["Date", new Date(payment.receivedAt).toLocaleString()] },
        { columns: ["Academic Year", activeYear?.name || "Unknown Year"] },
      ] },
      { title: "Student Information", headers: ["Field", "Value"], rows: [
        { columns: ["Student Name", studentName] },
        { columns: ["Class", cls?.ClassName || "-"] },
      ] },
      { title: "Payment Details", headers: ["Description", "Category", "Amount"], rows: allocationRows },
      { title: "Transaction Info", headers: ["Field", "Value"], rows: [
        { columns: ["Mode", payment.mode] },
        { columns: ["Reference", payment.reference || "-"] },
        { columns: ["Collected By", payment.collectedBy] },
      ] },
    ],
  });

  return <div style={{ padding: 20 }}>
    <h2>Receipt Preview</h2>
    <p><strong>Receipt No:</strong> {receiptNumber}</p>
    <p><strong>Student:</strong> {studentName}</p>
    <p><strong>Class:</strong> {cls?.ClassName || "-"}</p>
    <p><strong>Amount:</strong> ₹{payment.amount.toLocaleString("en-IN")}</p>
    <h3>Payment components</h3>
    {payment.allocations.length > 0 ? (
      <table>
        <thead><tr><th>Description</th><th>Category</th><th>Amount</th></tr></thead>
        <tbody>
          {payment.allocations.map((allocation) => (
            <tr key={allocation.chargeId}>
              <td>{allocation.description}</td>
              <td>{allocation.category}</td>
              <td>₹{allocation.amount.toLocaleString("en-IN")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : <p>No allocation detail available.</p>}
    <p><strong>Mode:</strong> {payment.mode}</p>
    {payment.reference && <p><strong>Reference:</strong> {payment.reference}</p>}
    <p><strong>Date:</strong> {new Date(payment.receivedAt).toLocaleString()}</p>
    <button onClick={handlePrint}>Print / Save as PDF</button>
  </div>;
}

export default PaymentReceipt;
