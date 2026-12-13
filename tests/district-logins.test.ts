import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyPassword } from "@/lib/auth/password";
import { loadSnapshots } from "@/lib/data/snapshot";
import { todayIST } from "@/lib/dates";
import { DEMO_PASSWORD } from "@/lib/db/seed";
import { ensureDistrictOperations, ensureOperationsForUser, evaluateDistrict } from "@/lib/db/simulate";
import { centreStaffEmail, districtAdminEmail, ensureStaffAccounts } from "@/lib/db/staff-accounts";
import { createTestDb, type TestDb } from "./helpers/db";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t?.close());

const one = <T>(sql: string, params: unknown[] = []) => t.sys(async (q) => (await q.query<T>(sql, params))[0]);
const n = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(sql, params)).n;
const idOf = async (email: string) => (await one<{ id: string }>(`select id from public.profiles where email = $1`, [email])).id;
const district = async (name: string) => (await one<{ id: string; code: string }>(`select id, code from public.districts where name = $1 and is_directory`, [name]));
const centre = async (name: string) => (await one<{ id: string; code: string }>(`select id, code from public.health_centres where name = $1 and is_directory`, [name]));
const visible = (user: string, sql: string) => t.as(user, async (q) => (await q.query<{ n: number }>(sql))[0].n);

describe("district-wise staff logins", () => {
  it("gives every Madhya Pradesh district an admin and every centre a staff login, once", async () => {
    expect(await n(`select count(*)::int as n from public.profiles where role = 'district_admin' and email like 'admin.mp-%'`)).toBe(51);
    expect(await n(`select count(*)::int as n from public.profiles p join public.health_centres h on h.id = p.facility_id where h.is_directory`)).toBe(1606);
    expect(await t.sys((q) => ensureStaffAccounts(q, "unused"))).toBe(0);
    const bhopal = await district("Bhopal");
    const admin = await one<{ district_id: string; full_name: string }>(`select district_id, full_name from public.profiles where email = $1`, [districtAdminEmail(bhopal.code)]);
    expect(admin.district_id).toBe(bhopal.id);
    expect(admin.full_name).toContain("Bhopal");
    const [hash] = await t.sys((q) => q.query<{ encrypted_password: string }>(`select encrypted_password from auth.users where email = $1`, [districtAdminEmail(bhopal.code)]));
    expect(verifyPassword(DEMO_PASSWORD, hash.encrypted_password)).toBe(true);
  });

  it("keeps a district hidden until its first sign-in, then shows simulated records", async () => {
    const bhopal = await district("Bhopal");
    const admin = await idOf(districtAdminEmail(bhopal.code));
    expect(await visible(admin, `select count(*)::int as n from public.health_centres`)).toBe(0);

    const before = await n(`select count(*)::int as n from public.alerts`);
    expect(await t.sys((q) => ensureOperationsForUser(q, admin))).toEqual({ districtId: bhopal.id, result: "new" });
    expect(await t.sys((q) => ensureDistrictOperations(q, bhopal.id))).toBe("ready");

    const centres = await n(`select count(*)::int as n from public.health_centres where district_id = $1`, [bhopal.id]);
    expect(centres).toBeGreaterThan(5);
    expect(await visible(admin, `select count(*)::int as n from public.health_centres`)).toBe(centres);
    expect(await visible(admin, `select count(*)::int as n from public.districts`)).toBe(1);
    expect(await visible(admin, `select count(*)::int as n from public.bed_status`)).toBeGreaterThan(centres);
    expect(await visible(admin, `select count(*)::int as n from public.staff`)).toBeGreaterThan(centres * 5);

    const snaps = await t.as(admin, (q) => loadSnapshots(q, { today: todayIST() }));
    expect(snaps.length).toBe(centres);
    expect(snaps.every((s) => s.medicines.length >= 10 && s.footfall.forecast.start)).toBe(true);

    // Alerts are worked out for Bhopal alone; other districts are left as they were.
    await t.sys((q) => evaluateDistrict(q, bhopal.id));
    const bhopalAlerts = await n(
      `select count(*)::int as n from public.alerts a join public.health_centres h on h.id = a.facility_id where h.district_id = $1`, [bhopal.id]);
    expect(bhopalAlerts).toBeGreaterThan(0);
    expect(await n(`select count(*)::int as n from public.alerts`)).toBe(before + bhopalAlerts);
    expect(await n(
      `select count(*)::int as n from public.transfer_recommendations r
         join public.health_centres a on a.id = r.recipient_facility_id
         join public.health_centres b on b.id = r.donor_facility_id
        where r.status = 'open' and a.district_id <> b.district_id`)).toBe(0);
  });

  it("limits each login to its own district or centre", async () => {
    const bhopal = await district("Bhopal");
    const indore = await district("Indore");
    const berasia = await centre("CHC Berasia");
    const staff = await idOf(centreStaffEmail(berasia.code));
    expect(await t.sys((q) => ensureOperationsForUser(q, staff))).toEqual({ districtId: bhopal.id, result: "ready" });
    expect(await visible(staff, `select count(*)::int as n from public.health_centres`)).toBe(1);
    expect(await visible(staff, `select count(*)::int as n from public.inventory_batches where facility_id <> '${berasia.id}'`)).toBe(0);

    const indoreAdmin = await idOf(districtAdminEmail(indore.code));
    expect(await visible(indoreAdmin, `select count(*)::int as n from public.health_centres`)).toBe(0);
    const bhopalAdmin = await idOf(districtAdminEmail(bhopal.code));
    expect(await visible(bhopalAdmin, `select count(*)::int as n from public.health_centres where district_id = '${indore.id}'`)).toBe(0);

    // The state observer sees the demo districts and the districts opened so far.
    const official = await t.user("official");
    expect(await visible(official, `select count(*)::int as n from public.districts`)).toBe(3);
  });

  it("lets a centre's staff see bookings made on the public site", async () => {
    const berasia = await centre("CHC Berasia");
    const staff = await idOf(centreStaffEmail(berasia.code));
    const svc = await one<{ id: string }>(`select id from public.services where code = 'SVC-OPD'`);
    await t.sys(async (q) => {
      const { ensureCentreSlots } = await import("@/lib/booking/slots");
      const { createAccount, bookSlot, listSlots } = await import("@/lib/booking/service");
      await ensureCentreSlots(q, berasia.id);
      const a = await createAccount(q, {
        fullName: "Queue Visitor", phone: "9811100077", password: "a-good-password", birthYear: null, sex: "undisclosed",
        addressText: "Berasia", latitude: 23.63, longitude: 77.43, locationSource: "locality", preferredLanguage: "en",
        consentData: true, consentLocation: true, consentSms: false, registeredVia: "self", registeredBy: null, isDemo: true, registrationKey: null,
      });
      const [slot] = await listSlots(q, svc.id, berasia.id);
      await bookSlot(q, { patientId: a.patientId, slotId: slot.id, idempotencyKey: "queue-1" });
    });
    expect(await visible(staff, `select count(*)::int as n from public.appointments where status = 'confirmed'`)).toBe(1);
  });
});
