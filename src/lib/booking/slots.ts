import { addDays, todayIST } from "../dates";
import type { Queryable } from "../db/types";

/** Hourly slots each service runs, with seats per hour at PHCs and CHCs. */
export const SLOT_PLAN: Record<string, { times: string[]; phc: number; chc: number }> = {
  "SVC-OPD": { times: ["09:00", "10:00", "11:00", "12:00", "14:00", "15:00"], phc: 4, chc: 8 },
  "SVC-ANC": { times: ["10:00", "11:00"], phc: 3, chc: 6 },
  "SVC-IMM": { times: ["09:00", "10:00"], phc: 5, chc: 8 },
  "SVC-NCD": { times: ["11:00", "12:00"], phc: 3, chc: 5 },
  "SVC-TB": { times: ["12:00"], phc: 2, chc: 3 },
  "SVC-SPEC": { times: ["10:00", "11:00", "14:00"], phc: 0, chc: 4 },
  "SVC-XRAY": { times: ["10:00", "14:00"], phc: 0, chc: 6 },
  "SVC-FEVER": { times: ["09:00", "11:00", "14:00"], phc: 4, chc: 6 },
  "SVC-LAB": { times: ["09:00", "10:00", "11:00"], phc: 6, chc: 12 },
  "SVC-PNC": { times: ["10:00", "12:00"], phc: 3, chc: 5 },
  "SVC-FP": { times: ["11:00", "15:00"], phc: 3, chc: 5 },
  "SVC-AYUSH": { times: ["10:00", "11:00"], phc: 3, chc: 4 },
  "SVC-PAED": { times: ["10:00", "11:00"], phc: 0, chc: 5 },
  "SVC-EYE": { times: ["10:00", "12:00"], phc: 0, chc: 5 },
  "SVC-DENT": { times: ["10:00", "11:00", "14:00"], phc: 0, chc: 4 },
  "SVC-MH": { times: ["14:00"], phc: 0, chc: 3 },
};

/** Patients can book from today up to this many days ahead. */
export const BOOKING_DAYS = 7;

export function bookingDates(today = todayIST()): string[] {
  return Array.from({ length: BOOKING_DAYS }, (_, i) => addDays(today, i));
}

/**
 * Create any missing slots for the booking period. Never alters existing slots.
 * Directory centres (the real Madhya Pradesh list, over 1,600 of them) get
 * slots only when someone opens one, so the table stays small.
 */
export async function ensureSlots(q: Queryable, today = todayIST(), facilityId: string | null = null): Promise<void> {
  const params: unknown[] = [today, addDays(today, BOOKING_DAYS - 1), facilityId];
  const tuples = Object.entries(SLOT_PLAN).flatMap(([code, p]) =>
    p.times.map((t) => {
      const i = params.push(code, t, p.phc, p.chc);
      return `($${i - 3}::text, $${i - 2}::time, $${i - 1}::int, $${i}::int)`;
    }),
  );
  await q.query(
    `insert into public.appointment_slots (facility_id, service_id, slot_date, start_time, end_time, capacity)
     select h.id, s.id, $1::date + d.n, p.start_time, p.start_time + interval '1 hour',
            case when h.facility_type = 'CHC' then p.chc else p.phc end
       from (values ${tuples.join(", ")}) as p(code, start_time, phc, chc)
       join public.services s on s.code = p.code
       join public.facility_services fs on fs.service_id = s.id and fs.is_active
       join public.health_centres h on h.id = fs.facility_id
      cross join generate_series(0, $2::date - $1::date) as d(n)
      where case when h.facility_type = 'CHC' then p.chc else p.phc end > 0
        and (case when $3::uuid is null then not h.is_directory else h.id = $3::uuid end)
     on conflict (facility_id, service_id, slot_date, start_time) do nothing`,
    params,
  );
}

let ensuredFor: string | null = null;
/** ensureSlots at most once per day per server process. */
export async function ensureSlotsDaily(q: Queryable): Promise<void> {
  const today = todayIST();
  if (ensuredFor === today) return;
  await ensureSlots(q, today);
  ensuredFor = today;
}

/** Open the booking period's slots for one centre (used for directory centres). */
export async function ensureCentreSlots(q: Queryable, facilityId: string, today = todayIST()): Promise<void> {
  await ensureSlots(q, today, facilityId);
}
