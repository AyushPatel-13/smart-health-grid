import directory from "./data/mp-centres.json";
import type { Queryable } from "./types";

// Real Primary and Community Health Centres of Madhya Pradesh, from the
// government's public directory (see scripts/import-mp-centres.ts). Only
// public facts are stored: name, type, district, block and map location.
// The services listed are the standard ones a PHC or CHC offers under the
// Indian Public Health Standards; they are not confirmed per centre.

export const DIRECTORY_SOURCE = directory.source;
export const DIRECTORY_STATE = "Madhya Pradesh";

type Row = [district: string, block: string, type: "PHC" | "CHC", name: string, address: string | null, lat: number, lon: number, nin: string | null, area: string];
const ROWS = directory.rows as Row[];

const PHC_SERVICES = ["SVC-OPD", "SVC-ANC", "SVC-IMM", "SVC-NCD", "SVC-TB", "SVC-EMG", "SVC-FEVER", "SVC-LAB", "SVC-PNC", "SVC-FP", "SVC-AYUSH"];
const CHC_SERVICES = [...PHC_SERVICES, "SVC-SPEC", "SVC-XRAY", "SVC-PAED", "SVC-EYE", "SVC-DENT", "SVC-MH"];

const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
function centreCode(r: Row): string {
  if (r[7]) return `MP-${r[7]}`.slice(0, 32);
  let h = 0;
  for (const ch of `${r[0]}|${r[3]}`) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return `MP-X${(h >>> 0).toString(36).toUpperCase()}`;
}

/** Add the directory centres that are missing. Never changes or removes anything. */
export async function loadStateDirectory(q: Queryable): Promise<number> {
  const [{ n }] = await q.query<{ n: number }>(`select count(*)::int as n from public.health_centres where is_directory`);
  const [{ s }] = await q.query<{ s: number }>(`select count(*)::int as s from public.services`);
  if (n >= ROWS.length || s === 0) return 0;

  const districts = [...new Set(ROWS.map((r) => r[0]))];
  await q.query(
    `insert into public.districts (code, name, state, is_demo, is_directory)
     select 'MP-' || c, d, $3, false, true from unnest($1::text[], $2::text[]) as t(d, c)
     on conflict (code) do nothing`,
    [districts, districts.map(slug), DIRECTORY_STATE],
  );

  const before = n;
  for (let i = 0; i < ROWS.length; i += 400) {
    const part = ROWS.slice(i, i + 400);
    await q.query(
      `insert into public.health_centres (code, name, facility_type, district_id, block, address, latitude, longitude,
              bed_capacity, operational_status, is_demo, is_directory, source_ref)
       select t.code, t.name, t.type, d.id, t.block, t.address, t.lat, t.lon, 0, 'operational', false, true, t.ref
         from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::float8[], $8::float8[], $9::text[])
              as t(code, name, type, district, block, address, lat, lon, ref)
         join public.districts d on d.code = 'MP-' || t.district
       on conflict (code) do nothing`,
      [
        part.map(centreCode), part.map((r) => r[3]), part.map((r) => r[2]), part.map((r) => slug(r[0])), part.map((r) => r[1]),
        part.map((r) => r[4] ?? `${r[1]}, ${r[0]} district, ${DIRECTORY_STATE}`), part.map((r) => r[5]), part.map((r) => r[6]), part.map((r) => r[7]),
      ],
    );
  }
  await q.query(
    `insert into public.facility_services (facility_id, service_id)
     select h.id, s.id from public.health_centres h join public.services s
       on s.code = any(case when h.facility_type = 'CHC' then $1::text[] else $2::text[] end)
      where h.is_directory
     on conflict (facility_id, service_id) do nothing`,
    [CHC_SERVICES, PHC_SERVICES],
  );
  const [{ after }] = await q.query<{ after: number }>(`select count(*)::int as after from public.health_centres where is_directory`);
  return after - before;
}
