// Builds src/lib/db/data/mp-centres.json from the government's "All India
// Health Centres Directory" (data.gov.in, as on 7 October 2016, NDSAP).
// Keeps only the Primary and Community Health Centres in Madhya Pradesh.
//   npx tsx scripts/import-mp-centres.ts path/to/INDIAN_health_centre.csv
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
if (!file) throw new Error("Pass the path to the directory CSV.");

function parse(line: string): string[] {
  const out: string[] = [];
  let cell = "", quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) { out.push(cell); cell = ""; }
    else cell += ch;
  }
  out.push(cell);
  return out.map((c) => c.trim());
}

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const title = (s: string) => tidy(s).toLowerCase().replace(/(^|[\s(.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
/** "PHC karond" -> "PHC Karond"; keeps the PHC/CHC prefix in capitals. */
const name = (s: string, type: string) => {
  const rest = tidy(s).replace(/^(u-?)?(phc|chc)[\s.:-]*/i, (m) => m.toUpperCase().replace(/[\s.:-]+$/, " "));
  const m = rest.match(/^(U-?PHC|UPHC|PHC|CHC) (.*)$/i);
  const body = m ? m[2] : rest;
  return `${m ? m[1].toUpperCase() : type} ${/[a-z]/.test(body) ? tidy(body) : title(body)}`.slice(0, 120);
};

const [header, ...lines] = readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
const col = Object.fromEntries(parse(header).map((h, i) => [h, i]));
const need = ["State Name", "District Name", "Subdistrict Name", "Facility Type", "Facility Name", "Facility Address", "Latitude", "Longitude", "ActiveFlag_C", "Location Type", "Nin_N"];
for (const h of need) if (!(h in col)) throw new Error(`Missing column ${h}`);

const seen = new Set<string>();
const rows: [string, string, "PHC" | "CHC", string, string | null, number, number, string | null, "R" | "U"][] = [];
for (const line of lines) {
  const r = parse(line);
  if (!/^madhya pradesh$/i.test(r[col["State Name"]])) continue;
  const type = r[col["Facility Type"]].toUpperCase();
  if (type !== "PHC" && type !== "CHC") continue;
  if (r[col["ActiveFlag_C"]] !== "Y") continue;
  const lat = Number(r[col["Latitude"]]), lon = Number(r[col["Longitude"]]);
  if (!(lat > 21 && lat < 27 && lon > 74 && lon < 83)) continue; // outside Madhya Pradesh
  const nin = /^\d{6,20}$/.test(r[col["Nin_N"]]) ? r[col["Nin_N"]] : null;
  const district = title(r[col["District Name"]]);
  const n = name(r[col["Facility Name"]], type);
  const key = nin ?? `${district}|${n}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const addr = tidy(r[col["Facility Address"]]);
  rows.push([district, title(r[col["Subdistrict Name"]]), type, n, addr && addr !== "NA" ? addr.slice(0, 200) : null,
    Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, nin, r[col["Location Type"]] === "Urban" ? "U" : "R"]);
}
rows.sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]) || a[3].localeCompare(b[3]));
writeFileSync("src/lib/db/data/mp-centres.json", JSON.stringify({
  source: "All India Health Centres Directory as on 7 October 2016, Ministry of Health and Family Welfare, data.gov.in (NDSAP)",
  columns: ["district", "block", "type", "name", "address", "lat", "lon", "nin", "area"],
  rows,
}));
console.log(`${rows.length} centres (${rows.filter((r) => r[2] === "PHC").length} PHC, ${rows.filter((r) => r[2] === "CHC").length} CHC) in ${new Set(rows.map((r) => r[0])).size} districts`);
