import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bookSlot, createAccount, listCentres, listDistricts, listServices, listSlots } from "@/lib/booking/service";
import { ensureCentreSlots, ensureSlots } from "@/lib/booking/slots";
import { loadStateDirectory } from "@/lib/db/directory";
import { loadSnapshots } from "@/lib/data/snapshot";
import { todayIST } from "@/lib/dates";
import { createTestDb, type TestDb } from "./helpers/db";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t?.close());

const count = (sql: string) => t.sys(async (q) => (await q.query<{ n: number }>(sql))[0].n);

describe("Madhya Pradesh directory", () => {
  it("adds every PHC and CHC once, and is safe to run again", async () => {
    expect(await count(`select count(*)::int as n from public.health_centres where is_directory and facility_type = 'PHC'`)).toBe(1287);
    expect(await count(`select count(*)::int as n from public.health_centres where is_directory and facility_type = 'CHC'`)).toBe(319);
    expect(await count(`select count(*)::int as n from public.districts where is_directory`)).toBe(51);
    expect(await t.sys(loadStateDirectory)).toBe(0);
    expect(await count(`select count(*)::int as n from public.health_centres where is_directory`)).toBe(1606);
  });

  it("never shows real centres on staff screens", async () => {
    for (const who of ["admin", "staff_chc"]) {
      const user = await t.user(who);
      const seen = await t.as(user, (q) =>
        q.query<{ n: number }>(`select count(*)::int as n from public.health_centres where is_directory`),
      );
      expect(seen[0].n).toBe(0);
      const districts = await t.as(user, (q) => q.query<{ n: number }>(`select count(*)::int as n from public.districts where is_directory`));
      expect(districts[0].n).toBe(0);
    }
    const snaps = await t.sys((q) => loadSnapshots(q, { today: todayIST() }));
    expect(snaps.some((s) => s.facility.code.startsWith("MP-"))).toBe(false);
    expect(await count(`select count(*)::int as n from public.alerts a join public.health_centres h on h.id = a.facility_id where h.is_directory`)).toBe(0);
  });

  it("opens times only when a real centre is chosen, and books there", async () => {
    await t.sys((q) => ensureSlots(q));
    expect(await count(`select count(*)::int as n from public.appointment_slots s join public.health_centres h on h.id = s.facility_id where h.is_directory`)).toBe(0);

    const opd = (await t.sys(listServices)).find((s) => s.code === "SVC-OPD")!.id;
    const bhopal = (await t.sys(listDistricts)).find((d) => d.name === "Bhopal")!;
    const centre = (await t.sys((q) => listCentres(q, opd, { lat: 23.26, lon: 77.41 }))).find((c) => c.district_id === bhopal.id)!;
    expect(centre.is_directory).toBe(true);
    expect(centre.seats).toBeNull();

    await t.sys((q) => ensureCentreSlots(q, centre.id));
    const slots = await t.sys((q) => listSlots(q, opd, centre.id));
    expect(slots.length).toBeGreaterThan(0);

    const acct = await t.sys((q) =>
      createAccount(q, {
        fullName: "Test Person", phone: "9812300001", password: "a-good-password", birthYear: null, sex: "undisclosed", addressText: null,
        latitude: 23.26, longitude: 77.41, locationSource: "locality", preferredLanguage: "en", consentData: true,
        consentLocation: true, consentSms: false, registeredVia: "self", registeredBy: null, isDemo: true, registrationKey: crypto.randomUUID(),
      }),
    );
    const slot = slots.at(-1)!;
    const b = await t.sys((q) => bookSlot(q, { patientId: acct.patientId, slotId: slot.id, idempotencyKey: crypto.randomUUID() }));
    expect(b.appointmentId).toBeTruthy();
  });

  it("offers standard services: specialists only at CHCs", async () => {
    const services = await t.sys(listServices);
    const spec = services.find((s) => s.code === "SVC-SPEC")!.id;
    const anc = services.find((s) => s.code === "SVC-ANC")!.id;
    const specCentres = (await t.sys((q) => listCentres(q, spec, null))).filter((c) => c.is_directory);
    expect(specCentres.length).toBe(319);
    expect(specCentres.every((c) => c.facility_type === "CHC")).toBe(true);
    expect((await t.sys((q) => listCentres(q, anc, null))).filter((c) => c.is_directory).length).toBe(1606);
  });
});
