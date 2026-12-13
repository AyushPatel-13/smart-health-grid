import { addDays, todayIST } from "../dates";
import { ensureSlots } from "../booking/slots";
import type { Queryable } from "./types";

// Daily upkeep for a permanent database. New appointment slots are opened,
// missed appointments are closed, and the FICTIONAL centres (is_demo) keep
// "reporting" so the staff dashboards do not go stale as days pass. Anything a
// person entered is left alone.

export async function dailyUpkeep(q: Queryable, today = todayIST()): Promise<void> {
  // One run at a time, and at most once a day, however many triggers fire.
  await q.query(`select pg_advisory_xact_lock(20261210)`);
  const done = await q.query(
    `select 1 from public.audit_logs where action = 'system.daily_upkeep' and entity_id = $1 limit 1`,
    [today],
  );
  if (done.length) return;

  await ensureSlots(q, today);
  await q.query(`update public.appointments set status = 'no_show' where status = 'confirmed' and slot_date < $1::date`, [today]);

  const [{ last }] = await q.query<{ last: string | null }>(`select max(stat_date) as last from public.patient_daily_stats where stat_date < $1::date`, [today]);
  if (last) {
    // Each missing day repeats the same weekday one week earlier.
    for (let day = addDays(last, 1), n = 0; day < today && n < 120; day = addDays(day, 1), n++) {
      await q.query(
        `insert into public.patient_daily_stats (facility_id, stat_date, opd_visits, recorded_by, notes)
         select p.facility_id, $1::date, greatest(0, round(p.opd_visits * (0.92 + 0.16 * random())))::int, p.recorded_by, 'Synthetic demo figure'
           from public.patient_daily_stats p join public.health_centres h on h.id = p.facility_id and (h.is_demo or h.simulated)
          where p.stat_date = $1::date - 7
         on conflict (facility_id, stat_date) do nothing`,
        [day],
      );
    }
  }

  const [{ rostered }] = await q.query<{ rostered: string | null }>(`select max(shift_date) as rostered from public.shifts`);
  if (rostered) {
    const until = addDays(today, 6);
    for (let day = addDays(rostered, 1), n = 0; day <= until && n < 120; day = addDays(day, 1), n++) {
      await q.query(
        `insert into public.shifts (facility_id, staff_id, shift_date, shift_type, created_by)
         select s.facility_id, s.staff_id, $1::date, s.shift_type, s.created_by
           from public.shifts s join public.health_centres h on h.id = s.facility_id and (h.is_demo or h.simulated)
          where s.shift_date = $1::date - 7
         on conflict (staff_id, shift_date, shift_type) do nothing`,
        [day],
      );
    }
  }
  await q.query(
    `insert into public.attendance (shift_id, facility_id, status, verification_status, notes, recorded_by, recorded_at, verified_by, verified_at)
     select s.id, s.facility_id, case when random() < 0.95 then 'present' else 'absent' end, 'verified', 'Synthetic demo record',
            s.created_by, now(), s.created_by, now()
       from public.shifts s
       join public.health_centres h on h.id = s.facility_id and (h.is_demo or h.simulated)
       left join public.attendance a on a.shift_id = s.id
      where a.id is null and s.created_by is not null and s.shift_date < $1::date and s.shift_date >= $1::date - 14`,
    [today],
  );
  // PHC-SDP-04 is deliberately left stale: it shows the "no recent data" alert.
  await q.query(
    `update public.bed_status b set verified_at = now() from public.health_centres h
      where h.id = b.facility_id and (h.is_demo or h.simulated) and h.code <> 'PHC-SDP-04' and b.verified_at < now() - interval '20 hours'`,
  );
  await q.query(
    `update public.diagnostic_services d set last_verified_at = now() from public.health_centres h
      where h.id = d.facility_id and (h.is_demo or h.simulated) and h.code <> 'PHC-SDP-04' and d.last_verified_at < now() - interval '3 days'`,
  );
  await q.query(
    `update public.health_centres set last_data_update = now() where (is_demo or simulated) and code <> 'PHC-SDP-04' and last_data_update < now() - interval '12 hours'`,
  );
  await q.query(
    `insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
     values (null, 'system', 'system.daily_upkeep', 'database', $1, '{}'::jsonb)`,
    [today],
  );
}
