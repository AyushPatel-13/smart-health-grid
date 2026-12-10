import { randomBytes } from "node:crypto";
import { haversineKm } from "../analytics/redistribution";
import { registerPatient, slotInstant, type RegisterInput } from "../allocation/service";
import { tieKey } from "../allocation/engine";
import { hashPassword, verifyPassword } from "../auth/password";
import { todayIST } from "../dates";
import type { Queryable } from "../db/types";
import { bookingDates } from "./slots";

// Public accounts and instant slot booking. Seats are the same seats the
// hourly batch allocation uses (appointment_slots), so the two can never
// overbook each other: the row lock and the CHECK constraint guard both.

/** Upcoming appointments one person may hold, so seats stay available to others. */
export const MAX_UPCOMING = 3;
/** A slot can be booked until this long before it starts. */
export const BOOKING_LEAD_MINUTES = 30;

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

/** Accepts "+91 98765 43210", "098765-43210" or plain digits; null if not an Indian mobile number. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "").replace(/^(?:0091|91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export async function createAccount(q: Queryable, input: Omit<RegisterInput, "phone"> & { phone: string; password: string }) {
  const taken = await q.query<{ registration_key: string | null }>(
    `select p.registration_key from public.patient_accounts a join public.patients p on p.id = a.patient_id where a.phone = $1`,
    [input.phone],
  );
  // The same submission replayed (double click, lost response) is not a conflict.
  if (taken[0] && (!input.registrationKey || taken[0].registration_key !== input.registrationKey)) throw new Error("ACCOUNT_EXISTS");
  const { password, ...patient } = input;
  const reg = await registerPatient(q, patient);
  if (!taken[0]) {
    const rows = await q.query<{ patient_id: string }>(
      `insert into public.patient_accounts (patient_id, phone, password_hash) values ($1, $2, $3)
       on conflict do nothing returning patient_id`,
      [reg.patientId, input.phone, hashPassword(password)],
    );
    if (!rows[0]) throw new Error("ACCOUNT_EXISTS");
  }
  return reg;
}

export async function verifyAccount(q: Queryable, phone: string, password: string): Promise<string | null> {
  const [row] = await q.query<{ patient_id: string; password_hash: string }>(
    `select patient_id, password_hash from public.patient_accounts where phone = $1`,
    [phone],
  );
  // Always compare, so a missing account takes as long as a wrong password.
  const valid = verifyPassword(password, row?.password_hash ?? "scrypt$00$00");
  return row && valid ? row.patient_id : null;
}

/** Set a new password. Returns false if the patient never made an online account. */
export async function setAccountPassword(q: Queryable, patientId: string, password: string): Promise<boolean> {
  const rows = await q.query(
    `update public.patient_accounts set password_hash = $2, password_changed_at = now() where patient_id = $1 returning patient_id`,
    [patientId, hashPassword(password)],
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

/** Centres able to provide service `sv` at facility `h`; same rules as the batch allocation. */
const ELIGIBLE = `h.operational_status <> 'non_operational' and h.latitude is not null
  and (sv.min_facility_type = 'PHC' or h.facility_type = 'CHC')
  and (sv.required_test_id is null or exists (
        select 1 from public.diagnostic_services ds
         where ds.facility_id = h.id and ds.test_id = sv.required_test_id and ds.status <> 'unavailable'))`;

export interface ServiceOption {
  id: string;
  code: string;
  name: string;
  name_hi: string | null;
  is_emergency: boolean;
  avg_consult_minutes: number;
}

export async function listServices(q: Queryable): Promise<ServiceOption[]> {
  return q.query<ServiceOption>(
    `select id, code, name, name_hi, is_emergency, avg_consult_minutes from public.services order by is_emergency, (code <> 'SVC-OPD'), name`,
  );
}

export interface CentreOption {
  id: string;
  code: string;
  name: string;
  name_hi: string | null;
  facility_type: string;
  block: string | null;
  latitude: number;
  longitude: number;
  seats: number;
  km: number | null;
}

/** Earliest bookable moment as IST date + time, for comparing with slot columns. */
function earliest(now: Date) {
  const ist = new Date(now.getTime() + BOOKING_LEAD_MINUTES * 60_000 + 330 * 60_000).toISOString();
  return { date: ist.slice(0, 10), time: ist.slice(11, 19) };
}

export async function listCentres(q: Queryable, serviceId: string, from: { lat: number; lon: number } | null, now = new Date()): Promise<CentreOption[]> {
  const dates = bookingDates();
  const e = earliest(now);
  const rows = await q.query<Omit<CentreOption, "km">>(
    `select h.id, h.code, h.name, h.name_hi, h.facility_type, h.block, h.latitude, h.longitude,
            coalesce(sum(s.capacity - s.allocated), 0)::int as seats
       from public.health_centres h
       join public.facility_services fs on fs.facility_id = h.id and fs.is_active and fs.service_id = $1
       join public.services sv on sv.id = fs.service_id
       left join public.appointment_slots s on s.facility_id = h.id and s.service_id = sv.id and s.is_active
            and (s.slot_date, s.start_time) >= ($2::date, $3::time) and s.slot_date <= $4::date
      where ${ELIGIBLE}
      group by h.id order by h.name`,
    [serviceId, e.date, e.time, dates[dates.length - 1]],
  );
  return rows
    .map((r) => ({ ...r, km: from ? Math.round(haversineKm(from, { lat: r.latitude, lon: r.longitude }) * 10) / 10 : null }))
    .sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
}

export interface SlotOption {
  id: string;
  slot_date: string;
  start_time: string;
  left: number;
}

export async function listSlots(q: Queryable, serviceId: string, facilityId: string, now = new Date()): Promise<SlotOption[]> {
  const dates = bookingDates();
  const e = earliest(now);
  return q.query<SlotOption>(
    `select s.id, s.slot_date, s.start_time::text as start_time, (s.capacity - s.allocated) as left
       from public.appointment_slots s
       join public.health_centres h on h.id = s.facility_id
       join public.services sv on sv.id = s.service_id
       join public.facility_services fs on fs.facility_id = h.id and fs.service_id = sv.id and fs.is_active
      where s.service_id = $1 and s.facility_id = $2 and s.is_active and s.capacity > 0
        and (s.slot_date, s.start_time) >= ($3::date, $4::time) and s.slot_date <= $5::date and ${ELIGIBLE}
      order by s.slot_date, s.start_time`,
    [serviceId, facilityId, e.date, e.time, dates[dates.length - 1]],
  );
}

// ---------------------------------------------------------------------------
// Booking
// ---------------------------------------------------------------------------
const code = (prefix: string) => `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;

/** Book one seat right away. Runs in the caller's transaction. */
export async function bookSlot(
  q: Queryable,
  input: { patientId: string; slotId: string; idempotencyKey: string; now?: Date },
): Promise<{ appointmentId: string; appointmentCode: string }> {
  const now = input.now ?? new Date();
  const key = `book:${input.patientId}:${input.idempotencyKey}`;

  // Locking the patient first makes their own simultaneous bookings take turns.
  const [patient] = await q.query<{ latitude: number; longitude: number; district_id: string | null }>(
    `select latitude, longitude, district_id from public.patients where id = $1 for update`,
    [input.patientId],
  );
  if (!patient || patient.latitude == null) throw new Error("PATIENT_NOT_FOUND");

  const [done] = await q.query<{ id: string; appointment_code: string }>(
    `select a.id, a.appointment_code from public.appointments a join public.appointment_requests r on r.id = a.request_id where r.idempotency_key = $1`,
    [key],
  );
  if (done) return { appointmentId: done.id, appointmentCode: done.appointment_code };

  const [slot] = await q.query<{
    id: string; facility_id: string; service_id: string; slot_date: string; start_time: string; left: number; facility: string; lat: number; lon: number;
  }>(
    `select s.id, s.facility_id, s.service_id, s.slot_date, s.start_time::text as start_time, (s.capacity - s.allocated) as left,
            h.name as facility, h.latitude as lat, h.longitude as lon
       from public.appointment_slots s
       join public.health_centres h on h.id = s.facility_id
       join public.services sv on sv.id = s.service_id
       join public.facility_services fs on fs.facility_id = h.id and fs.service_id = sv.id and fs.is_active
      where s.id = $1 and s.is_active and ${ELIGIBLE}
      for update of s`,
    [input.slotId],
  );
  const last = bookingDates(todayIST()).at(-1)!;
  if (!slot || slot.slot_date > last) throw new Error("SLOT_UNAVAILABLE");
  if (slotInstant(slot.slot_date, slot.start_time).getTime() < now.getTime() + BOOKING_LEAD_MINUTES * 60_000) throw new Error("SLOT_UNAVAILABLE");
  if (slot.left <= 0) throw new Error("SLOT_FULL");

  const e = earliest(new Date(now.getTime() - BOOKING_LEAD_MINUTES * 60_000));
  const upcoming = await q.query<{ slot_date: string; start_time: string }>(
    `select slot_date, start_time::text as start_time from public.appointments
      where patient_id = $1 and status = 'confirmed' and (slot_date, start_time) >= ($2::date, $3::time)
     union all
     select slot_date, start_time::text from public.appointment_requests
      where patient_id = $1 and status in ('pending', 'waitlisted') and (slot_date, start_time) >= ($2::date, $3::time)`,
    [input.patientId, e.date, e.time],
  );
  if (upcoming.some((u) => u.slot_date === slot.slot_date && u.start_time === slot.start_time)) throw new Error("TIME_CLASH");
  if (upcoming.length >= MAX_UPCOMING) throw new Error("BOOKING_LIMIT");

  const requestId = crypto.randomUUID();
  const km = Math.round(haversineKm({ lat: patient.latitude, lon: patient.longitude }, { lat: slot.lat, lon: slot.lon }) * 100) / 100;
  await q.query(
    `insert into public.appointment_requests (id, request_code, patient_id, service_id, slot_date, start_time, preferred_facility_id,
                                              latitude, longitude, district_id, status, tie_key, idempotency_key, decided_at)
     values ($1, $2, $3, $4, $5::date, $6::time, $7, $8, $9, $10, 'allocated', $11, $12, now())`,
    [requestId, code("REQ"), input.patientId, slot.service_id, slot.slot_date, slot.start_time, slot.facility_id,
      patient.latitude, patient.longitude, patient.district_id, tieKey("direct", requestId), key],
  );
  const seat = await q.query(
    `update public.appointment_slots set allocated = allocated + 1 where id = $1 and allocated < capacity returning id`,
    [slot.id],
  );
  if (!seat[0]) throw new Error("SLOT_FULL");
  const [appt] = await q.query<{ id: string; appointment_code: string }>(
    `insert into public.appointments (appointment_code, request_id, patient_id, slot_id, facility_id, service_id, slot_date, start_time,
                                      distance_km, preference_rank)
     values ($1, $2, $3, $4, $5, $6, $7::date, $8::time, $9, 1) returning id, appointment_code`,
    [code("APT"), requestId, input.patientId, slot.id, slot.facility_id, slot.service_id, slot.slot_date, slot.start_time, km],
  );
  await q.query(
    `insert into public.patient_notifications (patient_id, request_id, appointment_id, kind, params) values ($1, $2, $3, 'allocated', $4::jsonb)`,
    [input.patientId, requestId, appt.id,
      JSON.stringify({ facility: slot.facility, date: slot.slot_date, time: slot.start_time.slice(0, 5), km })],
  );
  await q.query(
    `insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, facility_id, details)
     values (null, 'patient', 'appointment.booked', 'appointment', $1, $2, $3::jsonb)`,
    [appt.id, slot.facility_id, JSON.stringify({ date: slot.slot_date, time: slot.start_time.slice(0, 5) })],
  );
  return { appointmentId: appt.id, appointmentCode: appt.appointment_code };
}

