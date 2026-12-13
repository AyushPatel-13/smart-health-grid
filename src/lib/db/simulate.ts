import { randomUUID } from "node:crypto";
import { addDays, istInstant, todayIST, weekday } from "../dates";
import { DIAGNOSTIC_TESTS, FIRST, Gen, LAST, MEDICINES } from "./seed";
import type { Queryable } from "./types";
import { evaluateAll } from "../engine/evaluate";

// SIMULATED operational records for the real Madhya Pradesh centres.
//
// The project has no real stock, bed, staff or attendance figures for these
// centres. So that a district's staff screens can be tried out, the first
// sign-in from a district generates invented records for its centres: 35 days
// of patient numbers and medicine use, current stock batches, beds, a staff
// roster with attendance, and test availability. Staff screens label them as
// simulated. Generation is per district, so only districts someone opens grow
// the database, and it happens once.

const HISTORY_DAYS = 35;
const WEEKDAY = [0.55, 1.25, 1.1, 1.0, 1.0, 0.95, 0.9]; // Sun..Sat
const UNAVAILABLE = [
  ["Reagent strips exhausted", null, "Reagent strips (2 boxes)"],
  ["Test kits out of stock", null, "Rapid test kits (50)"],
  ["Equipment fault", "Analyser awaiting service engineer", null],
  ["Lab technician on leave", null, null],
] as const;

function hashSeed(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

async function bulkInsert(q: Queryable, table: string, cols: string[], rows: unknown[][]) {
  const chunk = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params: unknown[] = [];
    const tuples = part.map((r) => `(${r.map((v) => (params.push(v), `$${params.length}`)).join(",")})`);
    await q.query(`insert into ${table} (${cols.join(",")}) values ${tuples.join(",")}`, params);
  }
}

export type SimulationResult = "new" | "ready" | "none";

/** Make sure a Madhya Pradesh district's centres have simulated records. */
export async function ensureDistrictOperations(q: Queryable, districtId: string, today = todayIST()): Promise<SimulationResult> {
  const check = () =>
    q.query<{ code: string; is_directory: boolean; simulated_at: string | null }>(
      `select code, is_directory, simulated_at from public.districts where id = $1`,
      [districtId],
    );
  const [first] = await check();
  if (!first || !first.is_directory) return "none";
  if (first.simulated_at) return "ready";
  await q.query(`select pg_advisory_xact_lock(hashtext('simulate:' || $1))`, [districtId]);
  const [d] = await check();
  if (d.simulated_at) return "ready";

  await q.query(`select set_config('shg.bulk_load', 'on', true)`);
  const centres = await q.query<{ id: string; code: string; facility_type: "PHC" | "CHC" }>(
    `select id, code, facility_type from public.health_centres where district_id = $1 and is_directory order by code`,
    [districtId],
  );
  const medRows = await q.query<{ id: string; code: string }>(`select id, code from public.medicines`);
  const testRows = await q.query<{ id: string; code: string }>(`select id, code from public.diagnostic_tests`);
  const [admin] = await q.query<{ id: string }>(
    `select id from public.profiles where role = 'district_admin' and district_id = $1 order by created_at limit 1`,
    [districtId],
  );
  const actor = admin?.id ?? null;
  const medId = new Map(medRows.map((m) => [m.code, m.id]));
  const testId = new Map(testRows.map((t) => [t.code, t.id]));
  const g = new Gen(hashSeed(d.code));
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const dayOffset = (i: number) => addDays(today, i - HISTORY_DAYS);

  const stats: unknown[][] = [];
  const fms: unknown[][] = [];
  const batches: unknown[][] = [];
  const txns: unknown[][] = [];
  const deliveries: unknown[][] = [];
  const beds: unknown[][] = [];
  const staff: unknown[][] = [];
  const shifts: unknown[][] = [];
  const attendance: unknown[][] = [];
  const diags: unknown[][] = [];
  const centreRows: unknown[][] = [];

  for (const c of centres) {
    const chc = c.facility_type === "CHC";
    const capacity = chc ? 300 : 100;
    const busy = g.next() < 0.06;
    const baseOpd = busy ? capacity * g.range(0.95, 1.1) : chc ? g.range(140, 250) : g.range(35, 90);
    const trend = g.range(-0.0015, 0.003);
    const opd: number[] = [];
    for (let i = 0; i < HISTORY_DAYS; i++) {
      const v = Math.max(0, Math.round(baseOpd * WEEKDAY[weekday(dayOffset(i))] * (1 + trend * (i - HISTORY_DAYS)) * g.range(0.88, 1.12)));
      opd.push(v);
      stats.push([c.id, dayOffset(i), v, Math.round(v * (chc ? 0.06 : 0.025) * g.range(0.6, 1.4)), Math.round(v * 0.05 * g.range(0.5, 1.5)), actor]);
    }

    // ---- medicines: two batches each, issued day by day (earliest expiry first)
    for (const m of MEDICINES) {
      const mid = medId.get(m.code);
      if (!mid || (m.chcOnly && !chc)) continue;
      if (m.code === "MED-ARV" && !chc && g.next() > 0.3) continue;
      const factor = g.range(0.75, 1.25);
      const demand = opd.map((v) => g.sround(v * m.rate * factor * g.range(0.85, 1.15)));
      const last30 = demand.slice(-30);
      const avg = last30.reduce((a, b) => a + b, 0) / last30.length;
      fms.push([c.id, mid, Math.max(1, Math.ceil(avg * 7)), chc ? 7 : 10]);

      const roll = g.next();
      const stockout = roll < 0.015;
      const low = !stockout && roll < 0.05;
      const nearExpiry = roll >= 0.09 && roll < 0.11;
      const targetDays = low ? g.range(3, 9) : roll < 0.09 ? g.range(110, 170) : g.range(30, 90);
      const totalDemand = demand.reduce((a, b) => a + b, 0);
      const total = stockout ? Math.max(0, totalDemand - Math.round(avg * 3)) : totalDemand + Math.round(targetDays * avg);
      const q1 = Math.round(total * 0.55);
      const sim = [
        { id: randomUUID(), received: q1, qty: 0, at: 0, expiry: addDays(today, g.int(150, 500)) },
        { id: randomUUID(), received: total - q1, qty: 0, at: 14, expiry: addDays(today, nearExpiry ? g.int(20, 45) : g.int(250, 700)) },
      ].filter((b) => b.received > 0);
      const tag = `${m.code.replace("MED-", "")}-${c.code.slice(-4)}`;
      for (let i = 0; i < HISTORY_DAYS; i++) {
        for (const b of sim) {
          if (b.at !== i) continue;
          b.qty += b.received;
          txns.push([c.id, mid, b.id, "receipt", b.received, b.qty, "Supply received (simulated)", actor, istInstant(dayOffset(i), 10)]);
        }
        let need = demand[i];
        for (const b of sim.filter((x) => x.at <= i && x.qty > 0).sort((x, y) => x.expiry.localeCompare(y.expiry))) {
          if (need <= 0) break;
          const take = Math.min(b.qty, need);
          b.qty -= take;
          need -= take;
          txns.push([c.id, mid, b.id, "issue", -take, b.qty, "OPD dispensing (simulated)", actor, istInstant(dayOffset(i), 12)]);
        }
      }
      sim.forEach((b, k) =>
        batches.push([b.id, c.id, mid, `${tag}-${k + 1}${g.int(10, 99)}`, b.received, b.qty, b.expiry,
          "MP Public Health Services Corp. (simulated)", k ? "district_warehouse" : "state_supply", istInstant(dayOffset(b.at), 10), actor]));
      if ((low || stockout) && g.next() < 0.5) {
        deliveries.push([c.id, mid, Math.max(1, Math.round(avg * 30)), addDays(today, g.int(2, 12)), "District warehouse (simulated)", "pending", actor]);
      }
    }

    // ---- beds
    const wards = chc
      ? [{ ward: "General", total: 20 }, { ward: "Maternity", total: 10 }, { ward: "Paediatric", total: 8 }]
      : [{ ward: "General", total: 6 }, { ward: "Maternity", total: 4 }];
    const full = g.next() < 0.05;
    for (const w of wards) {
      const oos = g.next() < 0.2 ? 1 : 0;
      const occ = full ? w.total - oos : Math.round((w.total - oos) * g.range(0.3, 0.75));
      const verified = hoursAgo(g.range(1, 16));
      beds.push([c.id, w.ward, w.total, occ, oos, actor, verified, verified]);
    }

    // ---- staff roster, a week of attendance, next week's shifts
    const plan = chc
      ? ["medical_officer", "medical_officer", "medical_officer", "specialist", "specialist", "staff_nurse", "staff_nurse", "staff_nurse",
        "staff_nurse", "staff_nurse", "staff_nurse", "pharmacist", "pharmacist", "lab_technician", "lab_technician"]
      : ["medical_officer", "medical_officer", "staff_nurse", "staff_nurse", "pharmacist", "lab_technician", "anm"];
    const doctorsAway = !chc && g.next() < 0.03;
    const counters: Record<string, number> = {};
    plan.forEach((designation, k) => {
      const j = (counters[designation] = (counters[designation] ?? 0) + 1) - 1;
      const sid = randomUUID();
      const doctor = designation === "medical_officer" || designation === "specialist";
      staff.push([sid, c.id, `EMP-${c.code}-${String(k + 1).padStart(2, "0")}`, `${doctor ? "Dr. " : ""}${g.pick(FIRST)} ${g.pick(LAST)} (Demo)`, designation]);
      for (let dd = -7; dd <= 6; dd++) {
        const day = addDays(today, dd);
        const wd = weekday(day);
        let type: string | null;
        if (designation === "medical_officer") type = wd === 0 ? (j === 0 ? "on_call" : null) : j === 0 ? "morning" : j === 1 ? "evening" : "night";
        else if (designation === "staff_nurse") type = (dd + 100 + j) % 7 === 6 ? null : ["morning", "evening", "night"][(dd + 100 + j) % 3];
        else type = wd === 0 ? null : "morning";
        if (!type) continue;
        const shiftId = randomUUID();
        shifts.push([shiftId, c.id, sid, day, type, actor]);
        if (dd > 0) continue;
        let status: string | null = "present";
        let verified = dd <= -2 ? g.next() < 0.95 : g.next() < 0.4;
        const r = g.next();
        if (r < 0.01) status = null;
        else if (r < 0.04) status = "approved_leave";
        else if (r < 0.055) { status = "absent"; verified = true; }
        if (doctorsAway && doctor && dd >= -3 && dd <= -1) { status = j === 0 ? "absent" : "approved_leave"; verified = true; }
        if (dd === 0) { status = type === "morning" && g.next() < 0.75 ? "present" : null; verified = false; }
        if (!status) continue;
        const ok = status === "approved_leave" || verified;
        attendance.push([shiftId, c.id, status, ok ? "verified" : "unverified",
          status === "approved_leave" ? "Leave approved by MO in-charge (simulated)" : null, actor,
          istInstant(day, type === "morning" ? 9 : type === "evening" ? 15 : 21, 15), ok ? actor : null, ok ? istInstant(addDays(day, 1), 11) : null]);
      }
    });

    // ---- diagnostic tests
    for (const t of DIAGNOSTIC_TESTS) {
      const tid = testId.get(t.code);
      if (!tid || (t.chcOnly && !chc)) continue;
      const r = g.next();
      const status = r < 0.025 ? "unavailable" : r < 0.05 ? "limited" : "available";
      const why = UNAVAILABLE[g.int(0, UNAVAILABLE.length - 1)];
      diags.push([c.id, tid, status, status === "limited" ? "Morning samples only (simulated)" : null,
        status === "unavailable" ? why[0] : null, status === "unavailable" ? why[1] : null, status === "unavailable" ? why[2] : null,
        status === "unavailable" ? addDays(today, g.int(3, 14)) : null, hoursAgo(g.next() < 0.02 ? 24 * 10 : g.range(2, 60)), actor]);
    }
    centreRows.push([c.id, chc ? 40 : 10, capacity, hoursAgo(g.range(1, 9))]);
  }

  // Capacity first: the bed rules check it.
  await q.query(
    `update public.health_centres h set bed_capacity = t.beds, opd_capacity_per_day = t.opd, last_data_update = t.updated, simulated = true
       from unnest($1::uuid[], $2::int[], $3::int[], $4::timestamptz[]) as t(id, beds, opd, updated)
      where h.id = t.id`,
    [centreRows.map((r) => r[0]), centreRows.map((r) => r[1]), centreRows.map((r) => r[2]), centreRows.map((r) => r[3])],
  );
  await bulkInsert(q, "public.patient_daily_stats", ["facility_id", "stat_date", "opd_visits", "ipd_admissions", "emergency_visits", "recorded_by"], stats);
  await bulkInsert(q, "public.facility_medicines", ["facility_id", "medicine_id", "min_safety_stock", "lead_time_days"], fms);
  await bulkInsert(q, "public.inventory_batches",
    ["id", "facility_id", "medicine_id", "batch_number", "quantity_received", "quantity_available", "expiry_date", "supplier", "source", "received_at", "created_by"], batches);
  await bulkInsert(q, "public.inventory_transactions",
    ["facility_id", "medicine_id", "batch_id", "txn_type", "quantity", "balance_after", "reason", "performed_by", "occurred_at"], txns);
  await bulkInsert(q, "public.expected_deliveries", ["facility_id", "medicine_id", "quantity", "expected_date", "source", "status", "created_by"], deliveries);
  await bulkInsert(q, "public.bed_status", ["facility_id", "ward", "total_beds", "occupied_beds", "out_of_service_beds", "updated_by", "verified_at", "updated_at"], beds);
  await bulkInsert(q, "public.staff", ["id", "facility_id", "employee_code", "full_name", "designation"], staff);
  await bulkInsert(q, "public.shifts", ["id", "facility_id", "staff_id", "shift_date", "shift_type", "created_by"], shifts);
  await bulkInsert(q, "public.attendance",
    ["shift_id", "facility_id", "status", "verification_status", "notes", "recorded_by", "recorded_at", "verified_by", "verified_at"], attendance);
  await bulkInsert(q, "public.diagnostic_services",
    ["facility_id", "test_id", "status", "restriction_note", "unavailability_reason", "equipment_issue", "required_supplies",
      "estimated_restoration_date", "last_verified_at", "updated_by"], diags);
  await q.query(
    `update public.staff set qualification = case designation when 'specialist' then 'MBBS, MD (Demo)' else 'MBBS (Demo)' end
      where is_doctor and facility_id = any($1::uuid[])`,
    [centres.map((c) => c.id)],
  );
  await q.query(`update public.districts set simulated_at = now() where id = $1`, [districtId]);
  await q.query(
    `insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
     values (null, 'system', 'district.simulated', 'district', $1, $2::jsonb)`,
    [districtId, JSON.stringify({ centres: centres.length, transactions: txns.length, note: "Simulated records for demonstration" })],
  );
  await q.query(`select set_config('shg.bulk_load', 'off', true)`);
  return "new";
}

/** Simulated records for the Madhya Pradesh district a staff member works in. */
export async function ensureOperationsForUser(
  q: Queryable,
  userId: string,
  today = todayIST(),
): Promise<{ districtId: string; result: SimulationResult } | null> {
  const [p] = await q.query<{ district_id: string | null }>(
    `select coalesce(p.district_id, h.district_id) as district_id
       from public.profiles p left join public.health_centres h on h.id = p.facility_id
      where p.id = $1`,
    [userId],
  );
  if (!p?.district_id) return null;
  return { districtId: p.district_id, result: await ensureDistrictOperations(q, p.district_id, today) };
}

/** Alerts and lending suggestions for one district (after its records appear). */
export async function evaluateDistrict(q: Queryable, districtId: string, today = todayIST()) {
  const ids = await q.query<{ id: string }>(`select id from public.health_centres where district_id = $1`, [districtId]);
  return evaluateAll(q, today, ids.map((r) => r.id));
}
