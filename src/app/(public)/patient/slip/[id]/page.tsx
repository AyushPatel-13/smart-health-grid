import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { PrintButton } from "@/components/public/print-button";
import { secondaryCta } from "@/components/public/ui";
import { Notice } from "@/components/ui/primitives";
import { getCurrentPatient } from "@/lib/booking/current";
import { OWNS } from "@/lib/booking/service";
import { withSystem } from "@/lib/db";
import { formatDay, localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Appointment slip" };

export default async function SlipPage({ params, searchParams }: PageProps<"/patient/slip/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const { t, tx, locale } = await getI18n();
  const patient = await getCurrentPatient();
  if (!patient) redirect(`/signin?next=${encodeURIComponent(`/patient/slip/${id}`)}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [a] = await withSystem((q) =>
    q.query<{
      appointment_code: string; status: string; slot_date: string; start_time: string; name: string; name_hi: string | null; service_id: string; facility_id: string; changeable: boolean;
      address: string | null; service: string; service_hi: string | null; person: string; person_code: string; person_phone: string | null; mine: boolean; lat: number | null; lon: number | null;
    }>(
      `select a.appointment_code, a.status, a.service_id, a.facility_id, ((a.slot_date + a.start_time) > (now() at time zone 'Asia/Kolkata')) as changeable, a.slot_date, a.start_time::text as start_time, h.name, h.name_hi, h.address,
              s.name as service, s.name_hi as service_hi, p.full_name as person, p.patient_code as person_code, p.phone as person_phone,
              a.patient_id = $2 as mine, h.latitude as lat, h.longitude as lon
         from public.appointments a join public.health_centres h on h.id = a.facility_id join public.services s on s.id = a.service_id
         join public.patients p on p.id = a.patient_id
        where a.id = $1 and ${OWNS("a", 2)}`,
      [id, patient.id],
    ),
  );
  if (!a) notFound();
  const when = `${formatDay(a.slot_date, locale)}, ${a.start_time.slice(0, 5)}`;
  const directions = a.lat !== null ? `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lon}` : null;
  // Only what the person needs to turn up: no phone number or Patient ID.
  const shareText = t("site.slip.shareText", {
    service: localName({ name: a.service, name_hi: a.service_hi }, locale),
    centre: localName(a, locale),
    when,
    code: a.appointment_code,
  }) + (directions ? `\n${directions}` : "");
  const mono = (v: string) => <span className="font-mono tracking-wide">{v}</span>;
  const rows = [
    { label: t("site.slip.number"), value: mono(a.appointment_code) },
    { label: t("site.book.patient"), value: a.person },
    ...(a.person_phone ? [{ label: t("site.account.phone"), value: mono(`••••••${a.person_phone.slice(-4)}`) }] : []),
    { label: t("patient.patientId"), value: mono(a.person_code) },
    ...(a.mine ? [] : [{ label: t("site.slip.bookedBy"), value: patient.full_name }]),
    { label: t("site.book.service"), value: localName({ name: a.service, name_hi: a.service_hi }, locale) },
    {
      label: t("site.book.centre"),
      value: (
        <>
          {localName(a, locale)}
          {a.address && <span className="block text-[13px] font-normal text-ink-muted">{a.address}</span>}
        </>
      ),
    },
    { label: t("site.book.when"), value: when },
  ];
  return (
    <div className="mx-auto max-w-xl space-y-4">
      {sp.new && a.status === "confirmed" && (
        <p role="status" className="no-print flex items-center gap-2 text-lg font-semibold text-emerald-800">
          <CheckCircle2 className="size-6" aria-hidden /> {t("site.slip.booked")}
        </p>
      )}
      {a.status === "cancelled" && <Notice tone="critical">{t("site.slip.cancelled")}</Notice>}
      <section className="rounded-xl border border-line bg-white">
        <div className="flex items-baseline justify-between gap-3 border-b-4 border-teal-600 px-5 py-4">
          <h1 className="text-xl font-semibold">{t("site.slip.title")}</h1>
          <span className="text-[13px] text-ink-muted">
            {t("app.name")} · {tx(`patient.apptStatus.${a.status}`)}
          </span>
        </div>
        <dl className="divide-y divide-line px-5">
          {rows.map((r) => (
            <div key={r.label} className="grid gap-x-4 py-3 text-[15px] sm:grid-cols-[10rem_1fr]">
              <dt className="text-ink-muted">{r.label}</dt>
              <dd className="font-medium">{r.value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-2 rounded-b-xl border-t border-line bg-slate-50 px-5 py-4 text-[13px]">
          <p>{t("site.slip.queue")}</p>
          <p className="text-ink-muted">{t("site.notice")}</p>
        </div>
      </section>
      <div className="no-print flex flex-wrap gap-3">
        <PrintButton label={t("site.slip.print")} />
        {a.status === "confirmed" && (
          <>
            {directions && (
              <a href={directions} target="_blank" rel="noopener noreferrer" className={secondaryCta}>{t("site.map.directions")}</a>
            )}
            <a
              href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={secondaryCta}
            >
              {t("site.slip.whatsapp")}
            </a>
            <a href={`/patient/slip/${id}/calendar`} className={secondaryCta}>{t("site.slip.calendar")}</a>
            {a.changeable && (
              <Link href={`/book?service=${a.service_id}&centre=${a.facility_id}&change=${id}`} className={secondaryCta}>
                {t("site.book.changeTime")}
              </Link>
            )}
          </>
        )}
        <Link href="/patient" className={secondaryCta}>{t("site.nav.mine")}</Link>
        <Link href="/book" className={secondaryCta}>{t("site.slip.another")}</Link>
      </div>
    </div>
  );
}
