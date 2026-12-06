import { useEffect, useState } from "react";
import { apiClient } from "../../services/apiClient";
import { useAcademicYear } from "../../context/AcademicYearContext";
import { useStudents } from "../../context/StudentContext";
import type { Trip } from "../../types/Supply";

function TripManager() {
  const { activeYear } = useAcademicYear();
  const { students } = useStudents();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [studentId, setStudentId] = useState("");
  const [form, setForm] = useState({ name: "", description: "", tripDate: "", fee: "", registrationDeadline: "", status: "OPEN" });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTrips = async () => {
    if (!activeYear?.id) return;
    try { setTrips(await apiClient.get<Trip[]>(`/api/trips?academicSessionId=${activeYear.id}`)); }
    catch (err: any) { setError(err.message || "Unable to load trips"); }
  };
  useEffect(() => { void loadTrips(); }, [activeYear?.id]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeYear?.id) return;
    try {
      await apiClient.post("/api/trips", { academicSessionId: activeYear.id, ...form, fee: Number(form.fee) });
      setMessage("Trip created."); setForm({ name: "", description: "", tripDate: "", fee: "", registrationDeadline: "", status: "OPEN" }); await loadTrips();
    } catch (err: any) { setError(err.message || "Unable to create trip"); }
  };

  const register = async (trip: Trip) => {
    if (!studentId) { setError("Select a student first"); return; }
    try {
      await apiClient.post(`/api/financial-accounts/${studentId}`);
      await apiClient.post(`/api/trips/${trip.id}/registrations`, { studentId });
      setMessage(`${studentId} registered for ${trip.name}; trip charge created.`);
      await loadTrips();
    } catch (err: any) { setError(err.message || "Unable to register student"); }
  };

  return <div style={{ padding: 24, maxWidth: 1100 }}>
    <h1>School Trips</h1>
    <p style={{ color: "#64748b" }}>Trips are optional registrations. They create a separate trip charge only when a student is registered.</p>
    {message && <p style={{ color: "#047857" }}>{message}</p>}{error && <p style={{ color: "#b91c1c" }}>{error}</p>}
    <section style={{ border: "1px solid #e2e8f0", padding: 18, borderRadius: 8, marginBottom: 20 }}><h2>Create trip</h2><form onSubmit={(event) => void create(event)} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}><input required placeholder="Trip name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /><input placeholder="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /><label>Date <input type="date" value={form.tripDate} onChange={(event) => setForm({ ...form, tripDate: event.target.value })} /></label><input required type="number" min="0" placeholder="Fee" value={form.fee} onChange={(event) => setForm({ ...form, fee: event.target.value })} /><label>Deadline <input type="date" value={form.registrationDeadline} onChange={(event) => setForm({ ...form, registrationDeadline: event.target.value })} /></label><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option>OPEN</option><option>DRAFT</option></select><button type="submit">Create trip</button></form></section>
    <section style={{ border: "1px solid #e2e8f0", padding: 18, borderRadius: 8 }}><h2>Register student</h2><select value={studentId} onChange={(event) => setStudentId(event.target.value)} style={{ padding: 8, minWidth: 300 }}><option value="">Select student</option>{students.filter((student) => student.status === "Active").map((student) => <option key={student.id} value={student.id}>{student.firstName} {student.lastName}</option>)}</select>{trips.map((trip) => <div key={trip.id} style={{ padding: 14, borderBottom: "1px solid #e2e8f0" }}><strong>{trip.name}</strong> · {trip.status} · ₹{trip.fee.toLocaleString("en-IN")} · registered: {trip.registeredCount}{trip.tripDate && ` · ${trip.tripDate}`}<button disabled={trip.status !== "OPEN" || !studentId} onClick={() => void register(trip)} style={{ marginLeft: 12 }}>Register selected student</button>{trip.description && <p>{trip.description}</p>}</div>)}</section>
  </div>;
}

export default TripManager;
