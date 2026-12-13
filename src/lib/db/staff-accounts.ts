import type { Queryable } from "./types";

// Sample staff logins for the Madhya Pradesh directory: one District Admin per
// district and one staff login per centre. They are demo logins for a student
// project, named by post rather than after any real person. All of them share
// the sample staff password (the published demo one locally, the private
// SHG_STAFF_PASSWORD on the hosted site).

export const STAFF_EMAIL_DOMAIN = "demo-shg.test";

const lower = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function districtAdminEmail(districtCode: string): string {
  return `admin.${lower(districtCode)}@${STAFF_EMAIL_DOMAIN}`;
}

export function centreStaffEmail(centreCode: string): string {
  return `staff.${lower(centreCode)}@${STAFF_EMAIL_DOMAIN}`;
}

/** Add any missing directory logins. Never changes or removes an existing one. */
export async function ensureStaffAccounts(q: Queryable, passwordHash: string): Promise<number> {
  const wanted = await q.query<{ email: string; full_name: string; role: string; district_id: string | null; facility_id: string | null }>(
    `select x.email, x.full_name, x.role, x.district_id, x.facility_id from (
        select 'admin.' || trim(both '-' from regexp_replace(lower(d.code), '[^a-z0-9]+', '-', 'g')) || '@' || $1 as email,
               left('District Health Admin, ' || d.name || ' (demo login)', 120) as full_name,
               'district_admin' as role, d.id as district_id, null::uuid as facility_id
          from public.districts d where d.is_directory
        union all
        select 'staff.' || trim(both '-' from regexp_replace(lower(h.code), '[^a-z0-9]+', '-', 'g')) || '@' || $1,
               left('Centre staff, ' || h.name || ' (demo login)', 120),
               'facility_staff', h.district_id, h.id
          from public.health_centres h where h.is_directory
      ) x
     where not exists (select 1 from auth.users u where lower(u.email) = x.email)`,
    [STAFF_EMAIL_DOMAIN],
  );
  if (!wanted.length) return 0;
  for (let i = 0; i < wanted.length; i += 500) {
    const part = wanted.slice(i, i + 500);
    await q.query(
      `with rows as (
         select gen_random_uuid() as id, t.email, t.full_name, t.role, t.district_id, t.facility_id
           from unnest($1::text[], $2::text[], $3::text[], $4::uuid[], $5::uuid[]) as t(email, full_name, role, district_id, facility_id)
       ), users as (
         insert into auth.users (id, email, encrypted_password, raw_user_meta_data)
         select id, email, $6, jsonb_build_object('full_name', full_name, 'demo', true) from rows
       )
       insert into public.profiles (id, email, full_name, role, district_id, facility_id)
       select id, email, full_name, role::public.app_role, district_id, facility_id from rows`,
      [
        part.map((r) => r.email), part.map((r) => r.full_name), part.map((r) => r.role),
        part.map((r) => r.district_id), part.map((r) => r.facility_id), passwordHash,
      ],
    );
  }
  return wanted.length;
}
