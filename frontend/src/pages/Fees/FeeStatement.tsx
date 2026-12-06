import { useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { useStudents } from "../../context/StudentContext";
import { useClasses } from "../../context/ClassContext";
import { useSections } from "../../context/SectionContext";
import { useFinance } from "../../context/FinanceContext";
import { summarizeAccount, type FinancialAccountSnapshot } from "../../types/Finance";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { printReport } from "../Reports/Utils/PrintUtils";
import "../../styles/FeeStatement.css";

function FeeStatement() {
    const { id } = useParams<{ id: string }>();
    const { students } = useStudents();
    const { classes } = useClasses();
    const { sections } = useSections();
    const { getAccountSnapshot } = useFinance();
    const { activeYear } = useAcademicYear();
    const student = students.find((item) => item.id === id);
    const [account, setAccount] = useState<FinancialAccountSnapshot | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!student || !activeYear?.id) return;
        let mounted = true;
        setLoading(true);
        getAccountSnapshot(student.id, activeYear.id).then((snapshot) => {
            if (mounted) setAccount(snapshot);
        }).catch(() => {
            if (mounted) setAccount(null);
        }).finally(() => {
            if (mounted) setLoading(false);
        });
        return () => { mounted = false; };
    }, [student?.id, activeYear?.id, getAccountSnapshot]);

    if (!student) return <p>Student not found.</p>;
    if (loading) return <p>Loading...</p>;
    if (!account) return <p>No financial account for the selected academic year.</p>;

    const summary = summarizeAccount(account);
    const cls = classes.find((item) => item.id === student.classID);
    const sec = sections.find((item) => item.id === student.sectionID);
    const payments = account.payments;
    const adjustments = account.adjustments;
    const charges = account.charges.filter((charge) => !charge.voidedAt);
    const money = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
    const shortId = (value: string) => value.slice(0, 8).toUpperCase();

    const printData = {
        title: "Fee Statement",
        meta: {
            academicYear: activeYear?.name || "-",
            studentName: `${student.firstName} ${student.lastName}`,
            reportType: "STATEMENT" as const,
            granularity: "YEARLY" as const,
            periodLabel: activeYear?.name || "-",
        },
        sections: [
            { title: "Student Details", headers: ["Field", "Value"], rows: [
                { columns: ["Name", `${student.firstName} ${student.lastName}`] },
                { columns: ["Class", cls?.ClassName ?? "-"] },
                { columns: ["Section", sec?.name ?? "-"] },
            ] },
            { title: "Fee Breakdown", headers: ["Fee Component", "Category", "Amount", "Outstanding"], rows: charges.map((charge) => ({
                columns: [charge.description, charge.category, money(charge.amount), money(charge.outstandingAmount)],
            })) },
            ...(adjustments.length > 0 ? [{ title: "Adjustments", headers: ["Type", "Reason", "Amount"], rows: adjustments.map((adjustment) => ({
                columns: [adjustment.type, adjustment.reason, money(adjustment.amount)],
            })) }] : []),
            ...(payments.length > 0 ? [{ title: "Payments", headers: ["Payment ID", "Date", "Mode", "Amount"], rows: payments.map((payment) => ({
                columns: [shortId(payment.id), new Date(payment.receivedAt).toLocaleDateString(), payment.mode, money(payment.amount)],
            })) }] : []),
            { title: "Summary", headers: ["Metric", "Value"], rows: [
                { columns: ["Total Charges", money(summary.totalCharges)] },
                { columns: ["Adjustments", money(summary.adjustments)] },
                { columns: ["Net Charges", money(summary.netCharges)] },
                { columns: ["Paid", money(summary.paid)] },
                { columns: ["Outstanding", money(summary.outstanding)] },
                { columns: ["Status", summary.status] },
            ] },
        ],
    };

    return <div className="statement-page">
        <div className="statement-header"><h1>Smart Kids Academy</h1><p>Fee Statement</p><p>Academic Year: {activeYear?.name || "-"}</p></div>
        <div className="statement-section"><h3>Student Details</h3><p><strong>Name:</strong> {student.firstName} {student.lastName}</p><p><strong>Class:</strong> {cls?.ClassName ?? "-"}</p><p><strong>Section:</strong> {sec?.name ?? "—"}</p></div>
        <div className="statement-section"><h3>Fee Breakdown</h3><table><thead><tr><th>Component</th><th>Category</th><th>Amount</th><th>Outstanding</th></tr></thead><tbody>{charges.map((charge) => <tr key={charge.id}><td>{charge.description}</td><td>{charge.category}</td><td>{money(charge.amount)}</td><td>{money(charge.outstandingAmount)}</td></tr>)}</tbody></table></div>
        {adjustments.length > 0 && <div className="statement-section"><h3>Adjustments</h3><table><tbody>{adjustments.map((adjustment) => <tr key={adjustment.id}><td>{adjustment.type} — {adjustment.reason}</td><td>{money(adjustment.amount)}</td></tr>)}</tbody></table></div>}
        {payments.length > 0 && <div className="statement-section"><h3>Payments</h3><table><thead><tr><th>Payment ID</th><th>Date</th><th>Mode</th><th>Amount</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td>{shortId(payment.id)}</td><td>{new Date(payment.receivedAt).toLocaleDateString()}</td><td>{payment.mode}</td><td>{money(payment.amount)}</td></tr>)}</tbody></table></div>}
        <div className="statement-summary"><p><strong>Total Charges:</strong> {money(summary.totalCharges)}</p><p><strong>Adjustments:</strong> {money(summary.adjustments)}</p><p><strong>Net Charges:</strong> {money(summary.netCharges)}</p><p><strong>Paid:</strong> {money(summary.paid)}</p><p><strong>Outstanding:</strong> {money(summary.outstanding)}</p><p><strong>Status:</strong> {summary.status}</p></div>
        <div className="print-actions"><button onClick={() => printReport(printData)}>Print / Save as PDF</button></div>
    </div>;
}

export default FeeStatement;
