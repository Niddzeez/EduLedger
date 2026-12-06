import { useEffect, useState } from "react";
import { apiClient } from "../../services/apiClient";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { useAuth } from "../../context/AuthContext";
import { useFinance } from "../../context/FinanceContext";
import type { FinancialAccountSnapshot, PaymentMode } from "../../types/Finance";
import type { Student } from "../../types/Student";

function CollectionDesk() {
    const { activeYear } = useAcademicYear();
    const { name } = useAuth();
    const { getAccountSnapshot, recordPayment } = useFinance();
    const [query, setQuery] = useState("");
    const [students, setStudents] = useState<Student[]>([]);
    const [selected, setSelected] = useState<Student | null>(null);
    const [account, setAccount] = useState<FinancialAccountSnapshot | null>(null);
    const [amount, setAmount] = useState("");
    const [mode, setMode] = useState<PaymentMode>("CASH");
    const [reference, setReference] = useState("");
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const trimmed = query.trim();
        if (!trimmed) {
            setStudents([]);
            return;
        }
        const timer = window.setTimeout(async () => {
            try {
                const response = await apiClient.get<{ data: Student[] }>(
                    `/api/students?search=${encodeURIComponent(trimmed)}&limit=20`
                );
                setStudents(response.data);
                setError(null);
            } catch (err: any) {
                setError(err.message || "Unable to search students");
            }
        }, 250);
        return () => window.clearTimeout(timer);
    }, [query]);

    const selectStudent = async (student: Student) => {
        setSelected(student);
        setStudents([]);
        setQuery(`${student.firstName} ${student.lastName}`);
        setMessage(null);
        setError(null);
        if (!activeYear?.id) return;
        try {
            setLoading(true);
            setAccount(await getAccountSnapshot(student.id, activeYear.id));
        } catch (err: any) {
            setError(err.message || "Unable to load financial account");
        } finally {
            setLoading(false);
        }
    };

    const submitPayment = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!selected || !activeYear?.id) return;
        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            setError("Enter a valid positive amount");
            return;
        }
        try {
            setLoading(true);
            const payment = await recordPayment({
                studentId: selected.id,
                academicSessionId: activeYear.id,
                amount: numericAmount,
                mode,
                collectedBy: name || "Admin",
                reference: reference.trim() || undefined,
            });
            setMessage(`Payment recorded. Transaction ${payment.id.slice(0, 8).toUpperCase()}.`);
            setAmount("");
            setReference("");
            setAccount(await getAccountSnapshot(selected.id, activeYear.id));
        } catch (err: any) {
            setError(err.message || "Unable to record payment");
        } finally {
            setLoading(false);
        }
    };

    const outstanding = account?.balance ?? 0;
    return <div style={{ padding: 24, maxWidth: 1000 }}>
        <h1>Collection Desk</h1>
        <p style={{ color: "#64748b" }}>Search a student, review the current account, and record an installment for {activeYear?.name || "the active year"}.</p>
        <div style={{ position: "relative", maxWidth: 560 }}>
            <input value={query} onChange={(event) => { setQuery(event.target.value); if (!selected) return; setSelected(null); setAccount(null); }} placeholder="Search name, phone, email, or guardian" style={{ width: "100%", padding: 12 }} />
            {students.length > 0 && <div style={{ position: "absolute", zIndex: 2, left: 0, right: 0, background: "white", border: "1px solid #cbd5e1" }}>{students.map((student) => <button key={student.id} onClick={() => void selectStudent(student)} style={{ display: "block", width: "100%", textAlign: "left", padding: 12, border: 0, borderBottom: "1px solid #e2e8f0", background: "white" }}><strong>{student.firstName} {student.lastName}</strong><br /><small>{student.phoneNumber || "No phone"} · {student.status}</small></button>)}</div>}
        </div>
        {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
        {message && <p style={{ color: "#047857" }}>{message}</p>}
        {selected && <div style={{ marginTop: 24, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
            <section style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 20 }}>
                <h2>{selected.firstName} {selected.lastName}</h2>
                <p>Student ID: <code>{selected.id}</code></p>
                <p>Phone: {selected.phoneNumber || "—"}</p>
                <p>Current outstanding: <strong>₹{outstanding.toLocaleString("en-IN")}</strong></p>
                <h3>Open charges</h3>
                {account?.charges.filter((charge) => charge.outstandingAmount > 0).map((charge) => <p key={charge.id}>{charge.description} ({charge.category}): ₹{charge.outstandingAmount.toLocaleString("en-IN")}</p>)}
                {!account && !loading && <p>No account has been provisioned for this student and year.</p>}
            </section>
            <form onSubmit={(event) => void submitPayment(event)} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 20 }}>
                <h2>Record payment</h2>
                <label>Amount<input type="number" min="1" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} style={{ display: "block", width: "100%", padding: 10, margin: "6px 0 14px" }} /></label>
                <label>Mode<select value={mode} onChange={(event) => setMode(event.target.value as PaymentMode)} style={{ display: "block", width: "100%", padding: 10, margin: "6px 0 14px" }}>{["CASH", "UPI", "BANK", "CARD", "CHEQUE"].map((item) => <option key={item}>{item}</option>)}</select></label>
                <label>Reference / receipt note<input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Optional" style={{ display: "block", width: "100%", padding: 10, margin: "6px 0 14px" }} /></label>
                <button type="submit" disabled={loading || !account} style={{ padding: "10px 18px" }}>{loading ? "Saving…" : "Record payment"}</button>
            </form>
        </div>}
    </div>;
}

export default CollectionDesk;
