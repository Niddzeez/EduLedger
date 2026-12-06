import { useEffect, useMemo, useState } from "react";
import { apiClient } from "../../services/apiClient";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { useStudents } from "../../context/StudentContext";
import { useClasses } from "../../context/ClassContext";
import type { SupplyCatalogItem, SupplyOrder, SupplyItemType } from "../../types/Supply";

function SupplyManager() {
  const { activeYear } = useAcademicYear();
  const { students } = useStudents();
  const { classes } = useClasses();
  const [studentId, setStudentId] = useState("");
  const [catalog, setCatalog] = useState<SupplyCatalogItem[]>([]);
  const [orders, setOrders] = useState<SupplyOrder[]>([]);
  const [catalogClassId, setCatalogClassId] = useState("");
  const [catalogItemType, setCatalogItemType] = useState<SupplyItemType | "ALL">("ALL");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [item, setItem] = useState({ itemType: "STATIONERY", classId: "", code: "", name: "", partName: "", size: "", unitPrice: "", openingQuantity: "" });

  const selectedStudent = students.find((student) => student.id === studentId);
  const orderClassId = selectedStudent?.classID || "";
  const catalogQueryClassId = studentId ? orderClassId : catalogClassId;
  const selectedItems = useMemo(() => catalog.filter((entry) => (quantities[entry.id] || 0) > 0).map((entry) => ({ catalogItemId: entry.id, quantity: quantities[entry.id] })), [catalog, quantities]);

  const loadData = async () => {
    if (!activeYear?.id) return;
    try {
      const query = new URLSearchParams({ academicSessionId: activeYear.id });
      if (catalogQueryClassId) query.set("classId", catalogQueryClassId);
      if (catalogItemType !== "ALL") query.set("itemType", catalogItemType);
      const [catalogData, orderData] = await Promise.all([
        apiClient.get<SupplyCatalogItem[]>(`/api/supplies/catalog?${query.toString()}`),
        studentId ? apiClient.get<SupplyOrder[]>(`/api/supplies/orders?academicSessionId=${activeYear.id}&studentId=${studentId}`) : Promise.resolve([]),
      ]);
      setCatalog(catalogData);
      setOrders(orderData);
    } catch (err: any) { setError(err.message || "Unable to load supplies"); }
  };

  useEffect(() => { void loadData(); }, [activeYear?.id, catalogQueryClassId, catalogItemType, studentId]);

  const createCatalogItem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeYear?.id) return;
    try {
      await apiClient.post("/api/supplies/catalog", { academicSessionId: activeYear.id, ...item, unitPrice: Number(item.unitPrice), openingQuantity: Number(item.openingQuantity) });
      setMessage("Supply item added to the annual catalog.");
      setItem({ itemType: "STATIONERY", classId: catalogClassId || orderClassId, code: "", name: "", partName: "", size: "", unitPrice: "", openingQuantity: "" });
      await loadData();
    } catch (err: any) { setError(err.message || "Unable to add catalog item"); }
  };

  const issueOrder = async () => {
    if (!studentId || !activeYear?.id || !selectedItems.length) { setError("Select a student and at least one item quantity"); return; }
    try {
      await apiClient.post(`/api/financial-accounts/${studentId}`);
      await apiClient.post("/api/supplies/orders", { studentId, academicSessionId: activeYear.id, items: selectedItems });
      setMessage("Supply order issued and student charges created.");
      setQuantities({});
      await loadData();
    } catch (err: any) { setError(err.message || "Unable to issue supply order"); }
  };

  const returnOne = async (order: SupplyOrder, itemId: string) => {
    const reason = window.prompt("Reason for return", "Size exchange / returned item");
    if (!reason) return;
    try {
      await apiClient.post(`/api/supplies/orders/${order.id}/returns`, { items: [{ orderItemId: itemId, quantity: 1, reason }] });
      setMessage("Item returned and the outstanding charge was adjusted.");
      await loadData();
    } catch (err: any) { setError(err.message || "Unable to process return"); }
  };

  const exchangeOne = async (order: SupplyOrder, itemId: string) => {
    const code = window.prompt(`Replacement catalog code (${catalog.map((entry) => entry.code).join(", ")})`);
    const replacement = catalog.find((entry) => entry.code.toLowerCase() === code?.trim().toLowerCase());
    if (!replacement) { if (code) setError("Replacement catalog code was not found for this class and year"); return; }
    try {
      await apiClient.post(`/api/supplies/orders/${order.id}/exchange`, { orderItemId: itemId, replacementCatalogItemId: replacement.id, quantity: 1, reason: "Student supply exchange" });
      setMessage("Supply item exchanged; the original charge was adjusted and the replacement charged.");
      await loadData();
    } catch (err: any) { setError(err.message || "Unable to process exchange"); }
  };

  return <div style={{ padding: 24, maxWidth: 1200 }}>
    <h1>Stationery & Uniforms</h1>
    <p style={{ color: "#64748b" }}>Maintain the annual catalog by class, issue student-specific items, and keep their charges and stock movements together.</p>
    {message && <p style={{ color: "#047857" }}>{message}</p>}{error && <p style={{ color: "#b91c1c" }}>{error}</p>}
    <section style={{ border: "1px solid #e2e8f0", padding: 18, borderRadius: 8, marginBottom: 20 }}>
      <h2>Annual catalog &amp; stock</h2>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <select value={catalogClassId} onChange={(event) => setCatalogClassId(event.target.value)} style={{ padding: 9 }}>
          <option value="">All classes</option>
          {classes.map((entry) => <option key={entry.id} value={entry.id}>Class {entry.ClassName}</option>)}
        </select>
        <select value={catalogItemType} onChange={(event) => setCatalogItemType(event.target.value as SupplyItemType | "ALL")} style={{ padding: 9 }}>
          <option value="ALL">Stationery &amp; uniform</option>
          <option value="STATIONERY">Stationery</option>
          <option value="UNIFORM">Uniform</option>
        </select>
      </div>
      {catalog.length === 0 ? <p>No catalog items found for these filters.</p> : (
        <table style={{ width: "100%" }}>
          <thead><tr><th style={{ textAlign: "left" }}>Item</th><th>Class</th><th>Type</th><th>Code</th><th>Size</th><th>Price</th><th>Available</th></tr></thead>
          <tbody>{catalog.map((entry) => <tr key={entry.id}>
            <td>{entry.name}{entry.partName && ` — ${entry.partName}`}</td>
            <td>{classes.find((classEntry) => classEntry.id === entry.classId)?.ClassName || entry.classId}</td>
            <td>{entry.itemType}</td>
            <td>{entry.code}</td>
            <td>{entry.size || "—"}</td>
            <td>₹{entry.unitPrice.toLocaleString("en-IN")}</td>
            <td>{entry.availableQuantity}</td>
          </tr>)}</tbody>
        </table>
      )}
    </section>
    <section style={{ border: "1px solid #e2e8f0", padding: 18, borderRadius: 8, marginBottom: 20 }}>
      <h2>Student order</h2>
      <select value={studentId} onChange={(event) => { setStudentId(event.target.value); setQuantities({}); }} style={{ padding: 9, minWidth: 320 }}><option value="">Select student</option>{students.filter((student) => student.status === "Active").map((student) => <option key={student.id} value={student.id}>{student.firstName} {student.lastName} · {student.phoneNumber || "no phone"}</option>)}</select>
      {selectedStudent && <p>Class: {classes.find((entry) => entry.id === selectedStudent.classID)?.ClassName || selectedStudent.classID || "Unassigned"}</p>}
      {studentId && <table style={{ width: "100%", marginTop: 12 }}><thead><tr><th style={{ textAlign: "left" }}>Item</th><th>Type</th><th>Price</th><th>Available</th><th>Quantity</th></tr></thead><tbody>{catalog.map((entry) => <tr key={entry.id}><td>{entry.name} {entry.partName && `— ${entry.partName}`} {entry.size && `(${entry.size})`}</td><td>{entry.itemType}</td><td>₹{entry.unitPrice}</td><td>{entry.availableQuantity}</td><td><input type="number" min="0" max={entry.availableQuantity} value={quantities[entry.id] || ""} onChange={(event) => setQuantities((current) => ({ ...current, [entry.id]: Number(event.target.value) }))} style={{ width: 70 }} /></td></tr>)}</tbody></table>}
      <button onClick={() => void issueOrder()} disabled={!studentId || !selectedItems.length} style={{ marginTop: 14, padding: "9px 15px" }}>Issue order & add charges</button>
    </section>
    <section style={{ border: "1px solid #e2e8f0", padding: 18, borderRadius: 8, marginBottom: 20 }}>
      <h2>Add catalog item</h2>
      <form onSubmit={(event) => void createCatalogItem(event)} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <select value={item.itemType} onChange={(event) => setItem({ ...item, itemType: event.target.value })}><option>STATIONERY</option><option>UNIFORM</option></select>
        <select required value={item.classId} onChange={(event) => setItem({ ...item, classId: event.target.value })}><option value="">Class</option>{classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.ClassName}</option>)}</select>
        {(["code", "name", "partName", "size", "unitPrice", "openingQuantity"] as const).map((field) => <input key={field} required={field === "code" || field === "name" || field === "unitPrice" || field === "openingQuantity"} type={field === "unitPrice" || field === "openingQuantity" ? "number" : "text"} placeholder={field} value={item[field]} onChange={(event) => setItem({ ...item, [field]: event.target.value })} />)}
        <button type="submit">Add catalog item</button>
      </form>
    </section>
    <section><h2>Student order history</h2>{orders.length === 0 ? <p>No orders for the selected student.</p> : orders.map((order) => <div key={order.id} style={{ border: "1px solid #e2e8f0", padding: 12, marginBottom: 8 }}><strong>{order.status}</strong> · {new Date(order.created_at || Date.now()).toLocaleString()} {order.items.map((entry) => <p key={entry.id}>{entry.itemName} {entry.partName && `— ${entry.partName}`} {entry.size && `(${entry.size})`} × {entry.quantity} <button onClick={() => void returnOne(order, entry.id)}>Return one</button> <button onClick={() => void exchangeOne(order, entry.id)}>Exchange one</button></p>)}</div>)}</section>
  </div>;
}

export default SupplyManager;
