import { getPool, withTransaction } from "../../config/postgres";
import { ConflictError, NotFoundError, UnprocessableError } from "../../shared/error";

export type TripStatus = "DRAFT" | "OPEN" | "CLOSED" | "CANCELLED";

export async function listTrips(academicSessionId?: string) {
    const params = academicSessionId ? [academicSessionId] : [];
    const where = academicSessionId ? "WHERE t.academic_session_id = $1" : "";
    const { rows } = await getPool().query(
        `SELECT t.*, COUNT(r.id) FILTER (WHERE r.status = 'REGISTERED')::int AS registered_count
         FROM trip_events t
         LEFT JOIN trip_registrations r ON r.trip_event_id = t.id
         ${where}
         GROUP BY t.id ORDER BY t.trip_date NULLS LAST, t.created_at DESC`, params
    );
    return rows.map((row) => ({
        id: row.id, academicSessionId: row.academic_session_id, name: row.name,
        description: row.description, tripDate: row.trip_date, fee: Number(row.fee),
        registrationDeadline: row.registration_deadline, status: row.status,
        registeredCount: Number(row.registered_count), createdBy: row.created_by,
    }));
}

export async function createTrip(input: {
    academicSessionId: string;
    name: string;
    description?: string;
    tripDate?: string;
    fee: number;
    registrationDeadline?: string;
    status: TripStatus;
    createdBy: string;
}) {
    const { rows } = await getPool().query(
        `INSERT INTO trip_events
            (academic_session_id, name, description, trip_date, fee,
             registration_deadline, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [input.academicSessionId, input.name.trim(), input.description?.trim() || null,
            input.tripDate || null, input.fee, input.registrationDeadline || null,
            input.status, input.createdBy]
    );
    return mapTrip(rows[0]);
}

export async function listTripRegistrations(tripId: string) {
    const { rows } = await getPool().query(
        `SELECT r.id, r.trip_event_id, r.student_id, r.financial_charge_id,
                r.status, r.created_by, r.created_at, t.name AS trip_name,
                t.fee
         FROM trip_registrations r JOIN trip_events t ON t.id = r.trip_event_id
         WHERE r.trip_event_id = $1 ORDER BY r.created_at DESC`, [tripId]
    );
    return rows.map((row) => ({ ...row, fee: Number(row.fee) }));
}

export async function registerStudentForTrip(input: {
    tripId: string;
    studentId: string;
    createdBy: string;
}) {
    return withTransaction(async (client) => {
        const { rows: trips } = await client.query(`SELECT id, academic_session_id, name, fee, status, registration_deadline FROM trip_events WHERE id = $1 FOR UPDATE`, [input.tripId]);
        const trip = trips[0];
        if (!trip) throw new NotFoundError("Trip", input.tripId);
        if (trip.status !== "OPEN") throw new UnprocessableError("Only open trips accept registrations");
        if (trip.registration_deadline && new Date(trip.registration_deadline).getTime() < Date.now()) throw new UnprocessableError("The trip registration deadline has passed");
        const account = await client.query(`SELECT student_id FROM student_financial_accounts WHERE student_id = $1 FOR UPDATE`, [input.studentId]);
        if (!account.rowCount) throw new NotFoundError("Student financial account", input.studentId);
        const existing = await client.query(`SELECT id FROM trip_registrations WHERE trip_event_id = $1 AND student_id = $2 AND status = 'REGISTERED'`, [input.tripId, input.studentId]);
        if (existing.rowCount) throw new ConflictError("Student is already registered for this trip");
        const { rows: registrations } = await client.query(`INSERT INTO trip_registrations (trip_event_id, student_id, status, created_by) VALUES ($1,$2,'REGISTERED',$3) RETURNING *`, [input.tripId, input.studentId, input.createdBy]);
        const registration = registrations[0];
        let chargeId: string | null = null;
        if (Number(trip.fee) > 0) {
            const { rows: charges } = await client.query(
                `INSERT INTO financial_charges
                    (student_id, academic_session_id, category, source_type,
                     source_entity_id, description, amount, priority, created_by)
                 VALUES ($1,$2,'TRIP','TRIP_REGISTRATION',$3,$4,$5,50,$6) RETURNING id`,
                [input.studentId, trip.academic_session_id, registration.id, `Trip: ${trip.name}`, trip.fee, input.createdBy]
            );
            chargeId = charges[0].id;
            await client.query(`UPDATE trip_registrations SET financial_charge_id = $1 WHERE id = $2`, [chargeId, registration.id]);
        }
        return { ...registration, financial_charge_id: chargeId, trip_name: trip.name, fee: Number(trip.fee) };
    });
}

export async function cancelTripRegistration(input: { registrationId: string; approvedBy: string }) {
    return withTransaction(async (client) => {
        const { rows } = await client.query(
            `SELECT r.id, r.status, r.financial_charge_id, t.name
             FROM trip_registrations r JOIN trip_events t ON t.id = r.trip_event_id
             WHERE r.id = $1 FOR UPDATE`, [input.registrationId]
        );
        const registration = rows[0];
        if (!registration) throw new NotFoundError("Trip registration", input.registrationId);
        if (registration.status !== "REGISTERED") throw new ConflictError("Trip registration is not active");
        await client.query(`UPDATE trip_registrations SET status = 'CANCELLED' WHERE id = $1`, [input.registrationId]);
        if (registration.financial_charge_id) {
            const { rows: chargeRows } = await client.query(`SELECT amount FROM financial_charges WHERE id = $1`, [registration.financial_charge_id]);
            await client.query(`INSERT INTO financial_charge_adjustments (charge_id, type, amount, reason, approved_by) VALUES ($1,'WAIVER',$2,$3,$4)`, [registration.financial_charge_id, -Number(chargeRows[0]?.amount ?? 0), `Trip registration cancelled: ${registration.name}`, input.approvedBy]);
        }
        return { success: true, status: "CANCELLED" };
    });
}

function mapTrip(row: any) {
    return { id: row.id, academicSessionId: row.academic_session_id, name: row.name, description: row.description, tripDate: row.trip_date, fee: Number(row.fee), registrationDeadline: row.registration_deadline, status: row.status, createdBy: row.created_by, registeredCount: Number(row.registered_count ?? 0) };
}
