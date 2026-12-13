import directory from "../db/data/mp-centres.json";
import { LOCALITIES } from "../db/seed-patients";

// Places a person can say they live in when signing up: every block (tehsil)
// of every district in Madhya Pradesh, from the health centre directory, plus
// the fictional demo localities. A block's location is the middle of its
// health centres, which is enough to list the nearest centres first.

export interface Place {
  value: string;
  district: string;
  name: string;
  name_hi: string | null;
  lat: number;
  lon: number;
  demo: boolean;
}

export const DEMO_GROUP = "demo";

function buildPlaces(): Place[] {
  const blocks = new Map<string, { district: string; block: string; lat: number; lon: number; n: number }>();
  for (const [district, block, , , , lat, lon] of directory.rows as [string, string, string, string, string | null, number, number][]) {
    const key = `${district}|${block}`;
    const b = blocks.get(key) ?? { district, block, lat: 0, lon: 0, n: 0 };
    b.lat += lat;
    b.lon += lon;
    b.n += 1;
    blocks.set(key, b);
  }
  const real = [...blocks.entries()]
    .map(([key, b]) => ({
      value: `MP|${key}`, district: b.district, name: b.block, name_hi: null,
      lat: Math.round((b.lat / b.n) * 1000) / 1000, lon: Math.round((b.lon / b.n) * 1000) / 1000, demo: false,
    }))
    .sort((a, b) => a.district.localeCompare(b.district) || a.name.localeCompare(b.name));
  const demo = LOCALITIES.map((l) => ({ value: l.name, district: DEMO_GROUP, name: l.name, name_hi: l.name_hi, lat: l.lat, lon: l.lon, demo: true }));
  return [...real, ...demo];
}

export const PLACES: Place[] = buildPlaces();
const BY_VALUE = new Map(PLACES.map((p) => [p.value, p]));

export function findPlace(value: string): Place | null {
  return BY_VALUE.get(value) ?? null;
}

/** "Berasia, Bhopal district, Madhya Pradesh" or the demo locality's name. */
export function placeLabel(p: Place): string {
  return p.demo ? p.name : `${p.name}, ${p.district} district, Madhya Pradesh`;
}
