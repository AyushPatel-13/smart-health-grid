import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelAppointment, verifyPatientAccess } from "@/lib/allocation/service";
import {
  accountEmail, addBookedPerson, bookSlot, changeableAppointment, createAccount, listCentres, listServices, listSlots, nearestAvailable,
  normalizePhone, setAccountEmail, setAccountPassword, verifyAccount,
} from "@/lib/booking/service";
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
  it("allows one upcoming booking per mobile number, and frees it on cancelling", async () => {
    const a = await signUp();
    const s = (await tomorrowSlots()).filter((x) => x.left > 0);
    const first = await book(a.patientId, s[0].id);
    await expect(book(a.patientId, s[1].id)).rejects.toThrow("BOOKING_LIMIT");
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

describe("changing the time", () => {
  const change = (patientId: string, slotId: string, replaceAppointmentId: string) =>
    t.sys((q) => bookSlot(q, { patientId, slotId, idempotencyKey: crypto.randomUUID(), replaceAppointmentId }));
  const status = async (id: string) =>
    (await t.sys((q) => q.query<{ status: string }>("select status from public.appointments where id = $1", [id])))[0].status;

  it("moves the appointment in one step and frees the old seat", async () => {
    const a = await signUp();
    const [s0, s1] = (await tomorrowSlots()).filter((x) => x.left > 1);
    const old = await book(a.patientId, s0.id);
    const moved = await change(a.patientId, s1.id, old.appointmentId);
    expect(await status(old.appointmentId)).toBe("cancelled");
    expect(await status(moved.appointmentId)).toBe("confirmed");
    const after = await tomorrowSlots();
    expect(after.find((x) => x.id === s0.id)!.left).toBe(s0.left);
    expect(after.find((x) => x.id === s1.id)!.left).toBe(s1.left - 1);
  });
  it("keeps the old appointment when the new time cannot be booked", async () => {
    const a = await signUp();
    const [s0] = (await tomorrowSlots()).filter((x) => x.left > 0);
    const old = await book(a.patientId, s0.id);
    await expect(change(a.patientId, crypto.randomUUID(), old.appointmentId)).rejects.toThrow("SLOT_UNAVAILABLE");
    await expect(change(a.patientId, s0.id, old.appointmentId)).rejects.toThrow("TIME_CLASH");
    expect(await status(old.appointmentId)).toBe("confirmed");
  });
  it("lets someone at the limit move their appointment, but not someone else's", async () => {
    const a = await signUp();
    const b = await signUp();
    const day = addDays(todayIST(), 5);
    const s = (await t.sys((q) => listSlots(q, opd, centre))).filter((x) => x.slot_date === day && x.left > 0);
    const first = await book(a.patientId, s[0].id);
    await change(a.patientId, s[3].id, first.appointmentId);
    await expect(change(b.patientId, s[4].id, first.appointmentId)).rejects.toThrow("APPOINTMENT_NOT_ACTIVE");
  });
  it("moves an appointment to another centre", async () => {
    const a = await signUp();
    const [here] = (await tomorrowSlots()).filter((x) => x.left > 0);
    const other = (await t.sys((q) => listCentres(q, opd, { lat: 25.415, lon: 82.028 })))[1].id;
    const there = (await t.sys((q) => listSlots(q, opd, other))).find((x) => x.left > 0)!;
    const old = await book(a.patientId, here.id);
    const moved = await change(a.patientId, there.id, old.appointmentId);
    const [row] = await t.sys((q) => q.query<{ facility_id: string }>("select facility_id from public.appointments where id = $1", [moved.appointmentId]));
    expect(row.facility_id).toBe(other);
  });
});

describe("booking for someone else", () => {
  const person = (bookerId: string, phone: string, fullName = "Family Member") =>
    t.sys((q) => addBookedPerson(q, bookerId, { fullName, phone, preferredLanguage: "en", isDemo: true }));
  const slotsOn = async (days: number) =>
    (await t.sys((q) => listSlots(q, opd, centre))).filter((x) => x.slot_date === addDays(todayIST(), days) && x.left > 0);

  it("books for another mobile number without using the booker's own", async () => {
    const a = await signUp();
    const s = await slotsOn(6);
    await book(a.patientId, s[0].id);
    const mum = await person(a.patientId, "9811100001", "Mum");
    expect(mum).not.toBe(a.patientId);
    expect(await person(a.patientId, "9811100001", "Mother")).toBe(mum); // same number, same record
    const b = await book(mum, s[1].id);
    expect(await t.sys((q) => changeableAppointment(q, a.patientId, b.appointmentId))).not.toBeNull();
    const stranger = await signUp();
    expect(await t.sys((q) => changeableAppointment(q, stranger.patientId, b.appointmentId))).toBeNull();
  });
  it("counts the limit by mobile number, across accounts", async () => {
    const a = await signUp();
    const c = await signUp();
    const s = await slotsOn(6);
    const forA = await person(a.patientId, "9811100002");
    const forC = await person(c.patientId, "9811100002"); // a different account, same number
    const first = await book(forA, s[2].id);
    await expect(book(forC, s[3].id)).rejects.toThrow("BOOKING_LIMIT");
    await t.sys((q) => cancelAppointment(q, first.appointmentId, "Changed plans", null));
    await book(forC, s[3].id);
  });
  it("treats the booker's own number as booking for themself", async () => {
    const phone = "9811100003";
    const a = await signUp(phone);
    expect(await person(a.patientId, phone)).toBe(a.patientId);
  });
});

describe("nearest available", () => {
  it("suggests the closest centre with a free seat at its earliest time", async () => {
    const from = { lat: 25.415, lon: 82.028 };
    const best = await t.sys((q) => nearestAvailable(q, opd, from));
    expect(best).not.toBeNull();
    const open = (await t.sys((q) => listCentres(q, opd, from))).filter((c) => c.seats !== 0);
    expect(best!.centre.id).toBe(open[0].id);
    const first = (await t.sys((q) => listSlots(q, opd, best!.centre.id))).find((x) => x.left > 0)!;
    expect(best!.slot.id).toBe(first.id);
  });
  it("finds real Madhya Pradesh centres near a location there", async () => {
    const best = await t.sys((q) => nearestAvailable(q, opd, { lat: 23.2599, lon: 77.4126 })); // Bhopal
    expect(best?.centre.is_directory).toBe(true);
    expect(best?.centre.district).toBe("Bhopal");
  });
});

describe("sign-up places", () => {
  it("covers every block of every Madhya Pradesh district, plus the demo localities", async () => {
    const { PLACES, findPlace } = await import("@/lib/booking/places");
    const real = PLACES.filter((p) => !p.demo);
    expect(new Set(real.map((p) => p.district)).size).toBe(51);
    expect(real.length).toBeGreaterThan(300);
    const berasia = findPlace("MP|Bhopal|Berasia")!;
    expect(berasia.lat).toBeGreaterThan(23);
    const a = await t.sys((q) =>
      createAccount(q, {
        fullName: "Bhopal Person", phone: "9811100009", password: "a-good-password", birthYear: null, sex: "undisclosed",
        addressText: "Berasia", latitude: berasia.lat, longitude: berasia.lon, locationSource: "locality", preferredLanguage: "en",
        consentData: true, consentLocation: true, consentSms: false, registeredVia: "self", registeredBy: null, isDemo: true, registrationKey: null,
      }),
    );
    const [row] = await t.sys((q) =>
      q.query<{ name: string }>("select d.name from public.patients p join public.districts d on d.id = p.district_id where p.id = $1", [a.patientId]),
    );
    expect(row.name).toBe("Bhopal");
  });
});

describe("account email", () => {
  it("is optional, can be added later and must look like an email", async () => {
    const a = await signUp();
    expect(await t.sys((q) => accountEmail(q, a.patientId))).toBeNull();
    await t.sys((q) => setAccountEmail(q, a.patientId, "someone@gmail.com"));
    expect(await t.sys((q) => accountEmail(q, a.patientId))).toBe("someone@gmail.com");
    await expect(t.sys((q) => setAccountEmail(q, a.patientId, "not-an-email"))).rejects.toThrow();
    await t.sys((q) => setAccountEmail(q, a.patientId, null));
    expect(await t.sys((q) => accountEmail(q, a.patientId))).toBeNull();
  });
});

describe("database access", () => {
  it("lets nobody call database functions without signing in", async () => {
    const rows = await t.sys((q) =>
      q.query<{ proname: string }>(
        `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')`,
      ),
    );
    expect(rows.map((r) => r.proname)).toEqual([]);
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
