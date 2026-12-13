"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { throttle, throttleKey } from "@/lib/actions/throttle";
import { nearestDistrict, roundCoord, verifyPatientAccess } from "@/lib/allocation/service";
import { clearPatientSession, getPatientSession, setPatientSession } from "@/lib/auth/patient-session";
import {
  addBookedPerson, bookablePerson, bookSlot, changeableAppointment, createAccount, normalizePhone, setAccountEmail, setAccountPassword, verifyAccount,
} from "@/lib/booking/service";
import { invalidateSnapshots } from "@/lib/data/snapshot-cache";
import { LOCALITIES } from "@/lib/db/seed-patients";
import { withSystem } from "@/lib/db";
import { isDemoMode } from "@/lib/env";
import { getI18n } from "@/lib/i18n/server";

const password = z.string().min(8, "validation.passwordMin").max(200);
const phone = z.string().transform((v, ctx) => {
  const n = normalizePhone(v);
  if (n) return n;
  ctx.addIssue({ code: "custom", message: "site.account.badPhone" });
  return z.NEVER;
});

function invalid(error: z.ZodError): ActionResult<never> {
  const fe: Record<string, string> = {};
  for (const i of error.issues) fe[i.path.join(".")] ??= i.message.includes(".") ? i.message : "validation.invalid";
  return fail("VALIDATION", fe);
}

const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "validation.required").max(120, "validation.tooLong"),
  phone,
  password,
  locality: z.string().refine((v) => LOCALITIES.some((l) => l.name === v), "validation.required"),
  consent: z.literal(true, { error: "patient.consentRequired" }),
  key: z.string().min(8).max(80),
  email: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() || null : v), z.union([z.null(), z.email("site.account.badEmail").max(200)])).optional(),
});

export async function signUpAction(input: unknown): Promise<ActionResult<{ patientCode: string; pin: string }>> {
  const p = signUpSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const d = p.data;
  // Generous: a whole classroom or clinic can share one network address.
  if (await throttle("signup", 60, 60 * 60_000)) return fail("patient.rateLimited");
  const loc = LOCALITIES.find((l) => l.name === d.locality)!;
  const { locale } = await getI18n();
  try {
    const reg = await withSystem((q) =>
      createAccount(q, {
        fullName: d.fullName, phone: d.phone, password: d.password, email: d.email ?? null, birthYear: null, sex: "undisclosed", addressText: loc.name,
        latitude: loc.lat, longitude: loc.lon, locationSource: "locality", preferredLanguage: locale,
        consentData: true, consentLocation: true, consentSms: false, registeredVia: "self", registeredBy: null,
        isDemo: isDemoMode(), registrationKey: d.key,
      }),
    );
    await setPatientSession(reg.patientId);
    return ok(undefined, undefined, { patientCode: reg.patientCode, pin: reg.pin });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "ACCOUNT_EXISTS" || /patient_accounts/.test(msg)) return fail("VALIDATION", { phone: "site.account.exists" });
    console.error("[shg] sign-up failed:", msg);
    return fail("UNKNOWN");
  }
}

export async function signInAction(input: unknown): Promise<ActionResult> {
  const p = z.object({ phone, password: z.string().min(1).max(200) }).safeParse(input);
  if (!p.success) return fail("site.account.wrong");
  const { phone: ph, password: pw } = p.data;
  if ((await throttle("signin", 60, 10 * 60_000)) || throttleKey("signin", ph, 10, 10 * 60_000)) return fail("login.rateLimited");
  const pid = await withSystem((q) => verifyAccount(q, ph, pw));
  if (!pid) return fail("site.account.wrong");
  await setPatientSession(pid);
  return ok();
}

export async function signOutAction(): Promise<void> {
  await clearPatientSession();
  redirect("/");
}

export async function resetPasswordAction(input: unknown): Promise<ActionResult> {
  const p = z.object({ patientCode: z.string().trim().min(6).max(20), pin: z.string().regex(/^\d{6}$/, "validation.invalid"), password }).safeParse(input);
  if (!p.success) return invalid(p.error);
  const { patientCode, pin, password: pw } = p.data;
  if ((await throttle("patient-login", 20, 10 * 60_000)) || throttleKey("pin", patientCode.toUpperCase(), 10, 60 * 60_000)) return fail("patient.rateLimited");
  const pid = await withSystem((q) => verifyPatientAccess(q, patientCode, pin));
  if (!pid) return fail("patient.invalidAccess");
  if (!(await withSystem((q) => setAccountPassword(q, pid, pw)))) return fail("site.account.noOnline");
  await setPatientSession(pid);
  return ok("site.account.passwordChanged");
}

const BOOKING_ERRORS = new Set(["SLOT_UNAVAILABLE", "SLOT_FULL", "TIME_CLASH", "BOOKING_LIMIT", "APPOINTMENT_NOT_ACTIVE"]);

export async function bookSlotAction(input: unknown): Promise<ActionResult<{ appointmentId: string }>> {
  const pid = await getPatientSession();
  if (!pid) return fail("NOT_AUTHENTICATED");
  const p = z.object({ slotId: z.guid(), key: z.string().min(8).max(80), replaceId: z.guid().optional(), forId: z.guid().optional() }).safeParse(input);
  if (!p.success) return fail("VALIDATION");
  if (throttleKey("book", pid, 20, 60 * 60_000)) return fail("login.rateLimited");
  try {
    const r = await withSystem(async (q) => {
      // Who the seat is for: the account holder, someone they booked for, or
      // (when changing) whoever holds the appointment being moved.
      let patientId = pid;
      if (p.data.replaceId) {
        const old = await changeableAppointment(q, pid, p.data.replaceId);
        if (!old) throw new Error("APPOINTMENT_NOT_ACTIVE");
        patientId = old.patient_id;
      } else if (p.data.forId && p.data.forId !== pid) {
        if (!(await bookablePerson(q, pid, p.data.forId))) throw new Error("PATIENT_NOT_FOUND");
        patientId = p.data.forId;
      }
      return bookSlot(q, { patientId, slotId: p.data.slotId, idempotencyKey: `${pid}:${p.data.key}`, replaceAppointmentId: p.data.replaceId });
    });
    invalidateSnapshots();
    return ok(undefined, undefined, { appointmentId: r.appointmentId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (BOOKING_ERRORS.has(msg)) return fail(msg);
    if (msg === "PATIENT_NOT_FOUND") return fail("NOT_AUTHENTICATED");
    const unique = (err as { code?: string }).code === "DUPLICATE";
    if (!unique) console.error("[shg] booking failed:", msg);
    return fail(unique ? "TIME_CLASH" : "UNKNOWN");
  }
}

/** Add someone to book for (name + their mobile number). Returns their id for the booking URL. */
export async function addPersonAction(input: unknown): Promise<ActionResult<{ personId: string }>> {
  const pid = await getPatientSession();
  if (!pid) return fail("NOT_AUTHENTICATED");
  const p = z
    .object({
      fullName: z.string().trim().min(2, "validation.required").max(120, "validation.tooLong"),
      phone,
      consent: z.literal(true, { error: "site.account.consentNeeded" }),
    })
    .safeParse(input);
  if (!p.success) return invalid(p.error);
  if (throttleKey("add-person", pid, 20, 60 * 60_000)) return fail("login.rateLimited");
  const { locale } = await getI18n();
  try {
    const personId = await withSystem((q) =>
      addBookedPerson(q, pid, { fullName: p.data.fullName, phone: p.data.phone, preferredLanguage: locale, isDemo: isDemoMode() }),
    );
    return ok(undefined, undefined, { personId });
  } catch (err) {
    console.error("[shg] add person failed:", err instanceof Error ? err.message : "");
    return fail("UNKNOWN");
  }
}

/** Add, change or remove the optional email on the signed-in account. */
export async function setEmailAction(input: unknown): Promise<ActionResult> {
  const pid = await getPatientSession();
  if (!pid) return fail("NOT_AUTHENTICATED");
  const p = z
    .object({ email: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() || null : v), z.union([z.null(), z.email("site.account.badEmail").max(200)])) })
    .safeParse(input);
  if (!p.success) return invalid(p.error);
  await withSystem((q) => setAccountEmail(q, pid, p.data.email));
  return ok(p.data.email ? "site.account.emailSaved" : "site.account.emailRemoved");
}

/** Use the phone's current location (rounded to about 100 m) to find the nearest centres. */
export async function saveLocationAction(input: unknown): Promise<ActionResult> {
  const pid = await getPatientSession();
  if (!pid) return fail("NOT_AUTHENTICATED");
  const p = z.object({ lat: z.number().min(6).max(38), lon: z.number().min(68).max(98) }).safeParse(input);
  if (!p.success) return fail("site.book.outsideIndia");
  const lat = roundCoord(p.data.lat), lon = roundCoord(p.data.lon);
  await withSystem(async (q) => {
    const district = await nearestDistrict(q, lat, lon);
    await q.query(
      `update public.patients set latitude = $2, longitude = $3, location_source = 'device', district_id = coalesce($4, district_id),
              address_text = null where id = $1`,
      [pid, lat, lon, district],
    );
  });
  return ok();
}
