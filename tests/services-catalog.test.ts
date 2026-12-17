import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXTRA_SERVICES, ensureServiceCatalog } from "@/lib/booking/catalog";
import { listCentres, listServices, listSlots } from "@/lib/booking/service";
import { ensureCentreSlots, ensureSlots } from "@/lib/booking/slots";
import { createTestDb, type TestDb } from "./helpers/db";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t?.close());

const n = (sql: string, p: unknown[] = []) => t.sys(async (q) => (await q.query<{ n: number }>(sql, p))[0].n);

describe("service catalogue", () => {
  it("offers 17 services and adds nothing twice", async () => {
    const services = await t.sys(listServices);
    expect(services).toHaveLength(8 + EXTRA_SERVICES.length);
    expect(await t.sys(ensureServiceCatalog)).toBe(0);
  });

  it("puts CHC-only services at CHCs and the rest everywhere", async () => {
    const at = (code: string, type: string) =>
      n(`select count(*)::int as n from public.facility_services fs join public.services s on s.id = fs.service_id
           join public.health_centres h on h.id = fs.facility_id where s.code = $1 and h.facility_type = $2`, [code, type]);
    expect(await at("SVC-EYE", "PHC")).toBe(0);
    expect(await at("SVC-EYE", "CHC")).toBe(319 + 3);
    expect(await at("SVC-FP", "PHC")).toBe(1287 + 10);
  });

  it("opens bookable times for the new services", async () => {
    await t.sys((q) => ensureSlots(q));
    const services = await t.sys(listServices);
    const dental = services.find((s) => s.code === "SVC-DENT")!;
    const centres = await t.sys((q) => listCentres(q, dental.id, null));
    expect(centres.length).toBeGreaterThan(0);
    expect(centres.every((c) => c.facility_type === "CHC")).toBe(true);
    const berasia = centres.find((c) => c.name === "CHC Berasia")!;
    await t.sys((q) => ensureCentreSlots(q, berasia.id));
    expect((await t.sys((q) => listSlots(q, dental.id, berasia.id))).length).toBeGreaterThan(0);
  });
});
