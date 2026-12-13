import { randomBytes } from "node:crypto";
import { haversineKm } from "../analytics/redistribution";
import { cancelAppointment, registerPatient, slotInstant, type RegisterInput } from "../allocation/service";
import { tieKey } from "../allocation/engine";
import { hashPassword, verifyPassword } from "../auth/password";
import { todayIST } from "../dates";
import type { Queryable } from "../db/types";
import { bookingDates, ensureCentreSlots } from "./slots";

// Public accounts and instant slot booking. Seats are the same seats the
// hourly batch allocation uses (appointment_slots), so the two can never
// overbook each other: the row lock and the CHECK constraint guard both.

/**
 * Upcoming bookings one mobile number may hold, so seats stay available to
 * others. Cancelling frees it at once. Counted by mobile number, so booking
 * for someone else with their number does not use up the booker's own.
 */
export const MAX_UPCOMING = 1;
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

export async function createAccount(q: Queryable, input: Omit<RegisterInput, "phone"> & { phone: string; password: string; email?: string | null }) {
  const taken = await q.query<{ registration_key: string | null }>(
    `select p.registration_key from public.patient_accounts a join public.patients p on p.id = a.patient_id where a.phone = $1`,
    [input.phone],
  );
  // The same submission replayed (double click, lost response) is not a conflict.
  if (taken[0] && (!input.registrationKey || taken[0].registration_key !== input.registrationKey)) throw new Error("ACCOUNT_EXISTS");
  const { password, email, ...patient } = input;
  const reg = await registerPatient(q, patient);
  if (!taken[0]) {
    const rows = await q.query<{ patient_id: string }>(
      `insert into public.patient_accounts (patient_id, phone, password_hash, email) values ($1, $2, $3, $4)
       on conflict do nothing returning patient_id`,
      [reg.patientId, input.phone, hashPassword(password), email ?? null],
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

/** Add, change or remove (null) the optional email on an account. */
export async function setAccountEmail(q: Queryable, patientId: string, email: string | null): Promise<void> {
  await q.query(`update public.patient_accounts set email = $2 where patient_id = $1`, [patientId, email]);
}

export async function accountEmail(q: Queryable, patientId: string): Promise<string | null> {
  const [r] = await q.query<{ email: string | null }>(`select email from public.patient_accounts where patient_id = $1`, [patientId]);
  return r?.email ?? null;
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

/**
 * Centres able to provide service `sv` at facility `h`; same rules as the batch
 * allocation. Directory centres have no test records, so their standard services count.
 */
const ELIGIBLE = `h.operational_status <> 'non_operational' and h.latitude is not null
  and (sv.min_facility_type = 'PHC' or h.facility_type = 'CHC')
  and (h.is_directory or sv.required_test_id is null or exists (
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
  district_id: string;
  district: string;
  is_directory: boolean;
  latitude: number;
  longitude: number;
  /** Seats left; null for a directory centre whose times are not opened yet. */
  seats: number | null;
  km: number | null;
}

export interface DistrictOption {
  id: string;
  name: string;
  name_hi: string | null;
  is_directory: boolean;
  centres: number;
}

/** Districts with at least one centre: the demo district first, then the real ones A to Z. */
export async function listDistricts(q: Queryable): Promise<DistrictOption[]> {
  return q.query<DistrictOption>(
    `select d.id, d.name, d.name_hi, d.is_directory, count(h.id)::int as centres
       from public.districts d join public.health_centres h on h.district_id = d.id
      group by d.id order by d.is_directory, d.name`,
  );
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
            h.district_id, d.name as district, h.is_directory,
            case when h.is_directory and count(s.id) = 0 then null
                 else coalesce(sum(s.capacity - s.allocated), 0)::int end as seats
       from public.health_centres h
       join public.districts d on d.id = h.district_id
       join public.facility_services fs on fs.facility_id = h.id and fs.is_active and fs.service_id = $1
       join public.services sv on sv.id = fs.service_id
       left join public.appointment_slots s on s.facility_id = h.id and s.service_id = sv.id and s.is_active
            and (s.slot_date, s.start_time) >= ($2::date, $3::time) and s.slot_date <= $4::date
      where ${ELIGIBLE}
      group by h.id, d.name order by h.name`,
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

/**
 * SQL test: appointment `a` belongs to patient $N, or to someone that patient
 * booked for. Use as OWNS("a", 2).
 */
export const OWNS = (a: string, n: number) =>
  `(${a}.patient_id = $${n} or exists (select 1 from public.patients bp where bp.id = ${a}.patient_id and bp.booked_by = $${n}))`;

/**
 * A confirmed appointment that can still be changed (not yet started), owned
 * by this patient or booked by them for someone else.
 */
export async function changeableAppointment(q: Queryable, patientId: string, appointmentId: string, now = new Date()) {
  const [a] = await q.query<{ id: string; patient_id: string; appointment_code: string; slot_id: string; service_id: string; facility_id: string; slot_date: string; start_time: string }>(
    `select a.id, a.patient_id, a.appointment_code, a.slot_id, a.service_id, a.facility_id, a.slot_date, a.start_time::text as start_time
       from public.appointments a where a.id = $1 and ${OWNS("a", 2)} and a.status = 'confirmed'`,
    [appointmentId, patientId],
  );
  if (!a || slotInstant(a.slot_date, a.start_time).getTime() <= now.getTime()) return null;
  return a;
}

/** Book one seat right away. Runs in the caller's transaction. */
export async function bookSlot(
  q: Queryable,
  input: { patientId: string; slotId: string; idempotencyKey: string; replaceAppointmentId?: string; now?: Date },
): Promise<{ appointmentId: string; appointmentCode: string }> {
  const now = input.now ?? new Date();
  const key = `book:${input.patientId}:${input.idempotencyKey}`;

  // Locking the patient first makes their own simultaneous bookings take turns.
  const [patient] = await q.query<{ latitude: number; longitude: number; district_id: string | null; phone: string | null }>(
    `select latitude, longitude, district_id, phone from public.patients where id = $1 for update`,
    [input.patientId],
  );
  if (!patient || patient.latitude == null) throw new Error("PATIENT_NOT_FOUND");
  // Everyone booking with the same mobile number takes turns, so the
  // one-booking limit holds even when two people use one number at once.
  if (patient.phone) await q.query(`select pg_advisory_xact_lock(hashtext('book-phone:' || $1))`, [patient.phone]);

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
  // Changing the time: the old seat is released in this same transaction, so
  // if the new booking fails for any reason the old appointment stays as it was.
  if (input.replaceAppointmentId) {
    const old = await changeableAppointment(q, input.patientId, input.replaceAppointmentId, now);
    if (!old) throw new Error("APPOINTMENT_NOT_ACTIVE");
    if (old.slot_id === slot.id) throw new Error("TIME_CLASH");
    await cancelAppointment(q, old.id, "Patient: changed to another time", null);
  }
  if (slot.left <= 0) throw new Error("SLOT_FULL");

  const e = earliest(new Date(now.getTime() - BOOKING_LEAD_MINUTES * 60_000));
  // Upcoming bookings for this person, or for anyone with the same mobile number.
  const upcoming = await q.query<{ slot_date: string; start_time: string; same: boolean }>(
    `select a.slot_date, a.start_time::text as start_time, a.patient_id = $1 as same
       from public.appointments a join public.patients p on p.id = a.patient_id
      where (a.patient_id = $1 or (p.phone is not null and p.phone = $4)) and a.status = 'confirmed'
        and (a.slot_date, a.start_time) >= ($2::date, $3::time)
     union all
     select r.slot_date, r.start_time::text, r.patient_id = $1
       from public.appointment_requests r join public.patients p on p.id = r.patient_id
      where (r.patient_id = $1 or (p.phone is not null and p.phone = $4)) and r.status in ('pending', 'waitlisted')
        and (r.slot_date, r.start_time) >= ($2::date, $3::time)`,
    [input.patientId, e.date, e.time, patient.phone],
  );
  if (upcoming.some((u) => u.same && u.slot_date === slot.slot_date && u.start_time === slot.start_time)) throw new Error("TIME_CLASH");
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


// ---------------------------------------------------------------------------
// Booking for someone else
// ---------------------------------------------------------------------------

export interface BookedPerson {
  id: string;
  full_name: string;
  phone: string;
}

/** People this account has booked for, most recent first. */
export async function listBookedPeople(q: Queryable, bookerId: string): Promise<BookedPerson[]> {
  return q.query<BookedPerson>(
    `select id, full_name, phone from public.patients where booked_by = $1 and phone is not null order by updated_at desc limit 20`,
    [bookerId],
  );
}

/** A person this account may book for: the booker themself, or someone they added. */
export async function bookablePerson(q: Queryable, bookerId: string, personId: string): Promise<BookedPerson | null> {
  const [p] = await q.query<BookedPerson>(
    `select id, full_name, coalesce(phone, '') as phone from public.patients where id = $1 and (id = $2 or booked_by = $2)`,
    [personId, bookerId],
  );
  return p ?? null;
}

/**
 * The patient record for someone this account books for. The same mobile
 * number gives back the same record (with the name updated), so their
 * bookings stay together. Nothing is shared with other accounts.
 */
export async function addBookedPerson(
  q: Queryable,
  bookerId: string,
  input: { fullName: string; phone: string; preferredLanguage: "en" | "hi"; isDemo: boolean },
): Promise<string> {
  const [booker] = await q.query<{ latitude: number; longitude: number; phone: string | null }>(
    `select latitude, longitude, phone from public.patients where id = $1`,
    [bookerId],
  );
  if (!booker || booker.latitude == null) throw new Error("PATIENT_NOT_FOUND");
  if (booker.phone === input.phone) return bookerId; // their own number: book as themself
  const [existing] = await q.query<{ id: string }>(
    `update public.patients set full_name = $3 where booked_by = $1 and phone = $2 returning id`,
    [bookerId, input.phone, input.fullName],
  );
  if (existing) return existing.id;
  const reg = await registerPatient(q, {
    fullName: input.fullName, phone: input.phone, birthYear: null, sex: "undisclosed", addressText: null,
    latitude: booker.latitude, longitude: booker.longitude, locationSource: "locality", preferredLanguage: input.preferredLanguage,
    consentData: true, consentLocation: true, consentSms: false, registeredVia: "on_behalf", registeredBy: null, isDemo: input.isDemo,
  });
  await q.query(`update public.patients set booked_by = $2 where id = $1`, [reg.patientId, bookerId]);
  return reg.patientId;
}

// ---------------------------------------------------------------------------
// Nearest available
// ---------------------------------------------------------------------------

/**
 * The nearest centre with a free seat for this service, and its earliest
 * open time. Looks at the closest centres first (opening times for real
 * directory centres as it goes) and stops at the first one with a seat.
 */
export async function nearestAvailable(
  q: Queryable,
  serviceId: string,
  from: { lat: number; lon: number },
  now = new Date(),
  look = 25,
): Promise<{ centre: CentreOption; slot: SlotOption } | null> {
  const centres = (await listCentres(q, serviceId, from, now)).slice(0, look);
  for (const centre of centres) {
    if (centre.seats === 0) continue;
    if (centre.is_directory) await ensureCentreSlots(q, centre.id);
    const slot = (await listSlots(q, serviceId, centre.id, now)).find((s) => s.left > 0);
    if (slot) return { centre, slot };
  }
  return null;
}
