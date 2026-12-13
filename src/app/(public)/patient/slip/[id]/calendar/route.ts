import { slotInstant } from "@/lib/allocation/service";
import { getCurrentPatient } from "@/lib/booking/current";
import { OWNS } from "@/lib/booking/service";
import { withSystem } from "@/lib/db";

// A calendar file (.ics) for one of the signed-in patient's appointments, so a
// phone can remind them. Works with Google Calendar, Apple Calendar and Outlook.
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");

export async function GET(_req: Request, ctx: RouteContext<"/patient/slip/[id]/calendar">) {
  const { id } = await ctx.params;
  const patient = await getCurrentPatient();
  if (!patient) return new Response("Sign in first.", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found.", { status: 404 });
  const [a] = await withSystem((q) =>
    q.query<{ appointment_code: string; status: string; slot_date: string; start_time: string; end_time: string; centre: string; address: string | null; service: string; person: string; person_code: string }>(
      `select a.appointment_code, a.status, p.full_name as person, p.patient_code as person_code, a.slot_date, a.start_time::text as start_time, s.end_time::text as end_time,
              h.name as centre, h.address, sv.name as service
         from public.appointments a
         join public.appointment_slots s on s.id = a.slot_id
         join public.health_centres h on h.id = a.facility_id
         join public.services sv on sv.id = a.service_id
         join public.patients p on p.id = a.patient_id
        where a.id = $1 and ${OWNS("a", 2)}`,
      [id, patient.id],
    ),
  );
  if (!a || a.status !== "confirmed") return new Response("Not found.", { status: 404 });
  const start = slotInstant(a.slot_date, a.start_time);
  const end = slotInstant(a.slot_date, a.end_time);
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Smart Health Grid//Appointments//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${id}@smart-health-grid`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end > start ? end : new Date(start.getTime() + 30 * 60_000))}`,
    `SUMMARY:${esc(`${a.service} - ${a.centre}`)}`,
    `LOCATION:${esc([a.centre, a.address].filter(Boolean).join(", "))}`,
    `DESCRIPTION:${esc(`Appointment ${a.appointment_code}. For ${a.person}, Patient ID ${a.person_code}. Arrive 10 minutes early. Student demonstration: not a real medical appointment.`)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT2H",
    "ACTION:DISPLAY",
    "DESCRIPTION:Health centre appointment in 2 hours",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${a.appointment_code}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
