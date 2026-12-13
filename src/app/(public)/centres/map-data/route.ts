import { withSystem } from "@/lib/db";

// Every centre's public map facts, compact, for the map. One row per centre:
// [id, name, name_hi, type, district, block, lat, lon, isDirectory].
export type MapCentre = [string, string, string | null, "PHC" | "CHC", string, string | null, number, number, boolean];

export async function GET() {
  const rows = await withSystem((q) =>
    q.query<{ r: MapCentre }>(
      `select json_build_array(h.id, h.name, h.name_hi, h.facility_type, d.name, h.block, h.latitude, h.longitude, h.is_directory) as r
         from public.health_centres h join public.districts d on d.id = h.district_id
        where h.latitude is not null and h.operational_status <> 'non_operational'
        order by h.is_directory, d.name, h.name`,
    ),
  );
  return Response.json(rows.map((x) => x.r), { headers: { "Cache-Control": "public, max-age=3600" } });
}
