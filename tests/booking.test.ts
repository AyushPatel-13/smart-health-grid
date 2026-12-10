import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelAppointment, verifyPatientAccess } from "@/lib/allocation/service";
import { bookSlot, createAccount, listCentres, listServices, listSlots, normalizePhone, setAccountPassword, verifyAccount } from "@/lib/booking/service";
import { safeNext } from "@/lib/booking/next";
import { BOOKING_DAYS, bookingDates, ensureSlots } from "@/lib/booking/slots";
import { addDays, todayIST } from "@/lib/dates";
import { dailyUpkeep } from "@/lib/db/upkeep";
import { createTestDb, type TestDb } from "./helpers/db";

let t: TestDb;
let opd: string;
let centre: string;
let n = 0;

async function signUp(phone = `98${String(10_000_000 + ++n)}`, key = `key-${crypto.randomUUID()}`) {
  return t.sys((q) =>
    createAccount(q, {
      fullName: "Test Person", phone, password: "a-good-password", birthYear: null, sex: "undisclosed", addressText: null,
      latitude: 25.415, longitude: 82.028, locationSource: "locality", preferredLanguage: "en", consentData: true,
      consentLocation: true, consentSms: false, registeredVia: "self", registeredBy: null, isDemo: true, registrationKey: key,
    }),
  );
}
const tomorrowSlots = async () => {
  const day = addDays(todayIST(), 4); // beyond the seeded days, so always open
  return (await t.sys((q) => listSlots(q, opd, centre))).filter((s) => s.slot_date === day);
};
const book = (patientId: string, slotId: string, key: string = crypto.randomUUID()) =>
  t.sys((q) => bookSlot(q, { patientId, slotId, idempotencyKey: key }));

beforeAll(async () => {
  t = await createTestDb();
  await t.sys((q) => ensureSlots(q));
  opd = (await t.sys(listServices)).find((s) => s.code === "SVC-OPD")!.id;
  centre = (await t.sys((q) => listCentres(q, opd, { lat: 25.415, lon: 82.028 })))[0].id;
});
afterAll(() => t?.close());

describe("phone numbers and redirects", () => {
  it("normalises Indian mobile numbers", () => {
    for (const v of ["9876543210", "+91 98765 43210", "098765-43210", "919876543210"]) expect(normalizePhone(v)).toBe("9876543210");
    for (const v of ["12345", "5876543210", "", "98765432101"]) expect(normalizePhone(v)).toBeNull();
  });
  it("only redirects inside the patient pages", () => {
    expect(safeNext("/book?service=a&slot=b")).toBe("/book?service=a&slot=b");
    for (const v of ["//evil.test", "https://evil.test", "/book//evil", "/\\evil", "/admin", "/bookevil", undefined]) {
      expect(safeNext(v)).toMatch(/^\/(patient|book\/\/evil)$/);
    }
  });
});

describe("accounts", () => {
  it("signs up, signs in and rejects a wrong password", async () => {
    const a = await signUp("9876500001");
    expect(await t.sys((q) => verifyAccount(q, "9876500001", "a-good-password"))).toBe(a.patientId);
    expect(await t.sys((q) => verifyAccount(q, "9876500001", "wrong"))).toBeNull();
    expect(await t.sys((q) => verifyAccount(q, "9876599999", "a-good-password"))).toBeNull();
  });
  it("refuses a second account on one number but accepts a replayed submission", async () => {
    const a = await signUp("9876500002", "same-key-1");
    expect((await signUp("9876500002", "same-key-1")).patientId).toBe(a.patientId);
    await expect(signUp("9876500002", "other-key-1")).rejects.toThrow("ACCOUNT_EXISTS");
  });
  it("resets the password with the Patient ID and PIN", async () => {
    const a = await signUp("9876500003");
    expect(await t.sys((q) => verifyPatientAccess(q, a.patientCode, a.pin))).toBe(a.patientId);
    expect(await t.sys((q) => setAccountPassword(q, a.patientId, "brand-new-pass"))).toBe(true);
    expect(await t.sys((q) => verifyAccount(q, "9876500003", "a-good-password"))).toBeNull();
    expect(await t.sys((q) => verifyAccount(q, "9876500003", "brand-new-pass"))).toBe(a.patientId);
  });
  it("never exposes credentials to signed-in staff", async () => {
    const admin = await t.user("admin");
    await expect(t.as(admin, (q) => q.query("select * from public.patient_accounts"))).rejects.toThrow(/permission denied/);
  });
});

describe("slots", () => {
  it("covers the booking period without duplicating or altering slots", async () => {
    const count = async () => (await t.sys((q) => q.query<{ n: number; a: number }>("select count(*)::int as n, sum(allocated)::int as a from public.appointment_slots")))[0];
    const before = await count();
    await t.sys((q) => ensureSlots(q));
    expect(await count()).toEqual(before);
    const days = new Set((await t.sys((q) => listSlots(q, opd, centre))).map((s) => s.slot_date));
    for (const d of bookingDates().slice(1)) expect(days).toContain(d);
    expect(bookingDates()).toHaveLength(BOOKING_DAYS);
  });
  it("lists the nearest centre first", async () => {
    const c = await t.sys((q) => listCentres(q, opd, { lat: 25.415, lon: 82.028 }));
    expect(c.map((x) => x.km)).toEqual([...c.map((x) => x.km!)].sort((a, b) => a - b));
  });
});

describe("booking", () => {
  it("confirms a seat immediately and is safe to retry", async () => {
    const a = await signUp();
    const [slot] = await tomorrowSlots();
    const first = await book(a.patientId, slot.id, "retry-key");
    const again = await book(a.patientId, slot.id, "retry-key");
    expect(again.appointmentId).toBe(first.appointmentId);
    expect((await tomorrowSlots()).find((s) => s.id === slot.id)!.left).toBe(slot.left - 1);
  });
  it("refuses two appointments at the same time", async () => {
    const a = await signUp();
    const slot = (await tomorrowSlots())[1];
    await book(a.patientId, slot.id);
    await expect(book(a.patientId, slot.id)).rejects.toThrow("TIME_CLASH");
  });
  it("limits how many seats one person can hold, and frees them on cancelling", async () => {
    const a = await signUp();
    const s = (await tomorrowSlots()).filter((x) => x.left > 0);
    const first = await book(a.patientId, s[0].id);
    await book(a.patientId, s[1].id);
    await book(a.patientId, s[2].id);
    await expect(book(a.patientId, s[3].id)).rejects.toThrow("BOOKING_LIMIT");
    await t.sys((q) => cancelAppointment(q, first.appointmentId, "Changed plans", null));
    await book(a.patientId, s[0].id); // the same time can be booked again
  });
  it("never overbooks a slot", async () => {
    const last = (await tomorrowSlots()).at(-1)!;
    const people = await Promise.all(Array.from({ length: last.left + 2 }, () => signUp()));
    const results = await Promise.allSettled(people.map((p) => book(p.patientId, last.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(last.left);
    for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toContain("SLOT_FULL");
  });
  it("refuses slots that have started or do not exist", async () => {
    const a = await signUp();
    const [slot] = await tomorrowSlots();
    const later = new Date(Date.now() + 6 * 86_400_000);
    await expect(t.sys((q) => bookSlot(q, { patientId: a.patientId, slotId: slot.id, idempotencyKey: "late-key1", now: later }))).rejects.toThrow("SLOT_UNAVAILABLE");
    await expect(book(a.patientId, crypto.randomUUID())).rejects.toThrow("SLOT_UNAVAILABLE");
  });
  it("shows the booking to the centre's staff but not to other centres", async () => {
    const a = await signUp();
    const slot = (await tomorrowSlots()).find((s) => s.left > 0)!;
    const b = await book(a.patientId, slot.id);
    const see = async (user: string) => t.as(await t.user(user), (q) => q.query("select 1 from public.appointments where id = $1", [b.appointmentId]));
    expect(await see("staff_amarpur")).toHaveLength(1);
    expect(await see("staff_chc")).toHaveLength(0);
  });
});

describe("daily upkeep", () => {
  it("keeps the sample centres current, once per day", async () => {
    const future = addDays(todayIST(), 3);
    await t.sys((q) => dailyUpkeep(q, future));
    const [s] = await t.sys((q) =>
      q.query<{ stats: string; shifts: string; slots: string }>(
        `select (select max(stat_date) from public.patient_daily_stats) as stats, (select max(shift_date) from public.shifts) as shifts,
                (select max(slot_date) from public.appointment_slots) as slots`,
      ),
    );
    expect(s).toEqual({ stats: addDays(future, -1), shifts: addDays(future, 6), slots: addDays(future, BOOKING_DAYS - 1) });
    const runs = () => t.sys((q) => q.query("select 1 from public.audit_logs where action = 'system.daily_upkeep'"));
    const before = (await runs()).length;
    await t.sys((q) => dailyUpkeep(q, future));
    expect(await runs()).toHaveLength(before);
  });
});
