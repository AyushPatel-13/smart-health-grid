import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Activity, Baby, BadgeIndianRupee, Brain, Eye, FlaskConical, HeartHandshake, HeartPulse, Leaf, Scan, ShieldPlus, Siren, Smile, Stethoscope, Syringe,
  TestTube, Thermometer, Users, type LucideIcon,
} from "lucide-react";
import { CentresMap } from "@/components/public/centres-map";
import { rowCard, secondaryCta, tealCta } from "@/components/public/ui";
import { getCurrentUser } from "@/lib/auth/user";
import { getCurrentPatient } from "@/lib/booking/current";
import { listServices } from "@/lib/booking/service";
import { bookingDates, ensureSlotsDaily } from "@/lib/booking/slots";
import { withSystem } from "@/lib/db";
import { formatDay, formatNumber, localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

const ICONS: Record<string, LucideIcon> = {
  "SVC-OPD": Stethoscope, "SVC-ANC": Baby, "SVC-IMM": Syringe, "SVC-NCD": Activity, "SVC-TB": TestTube,
  "SVC-SPEC": ShieldPlus, "SVC-XRAY": Scan, "SVC-EMG": Siren, "SVC-FEVER": Thermometer, "SVC-LAB": FlaskConical,
  "SVC-PNC": HeartHandshake, "SVC-FP": Users, "SVC-AYUSH": Leaf, "SVC-PAED": Baby, "SVC-EYE": Eye, "SVC-DENT": Smile, "SVC-MH": Brain,
};

export default async function Home() {
  if (await getCurrentUser()) redirect("/dashboard");
  const { t, locale } = await getI18n();
  const patient = await getCurrentPatient();
  const dates = bookingDates();
  const { services, stats, next } = await withSystem(async (q) => {
    await ensureSlotsDaily(q);
    const services = await listServices(q);
    const [stats] = await q.query<{ centres: number; seats: number }>(
      `select (select count(*)::int from public.health_centres where operational_status <> 'non_operational') as centres,
              (select coalesce(sum(capacity - allocated), 0)::int from public.appointment_slots
                where is_active and slot_date > $1::date and slot_date <= $2::date) as seats`,
      [dates[0], dates[dates.length - 1]],
    );
    // The signed-in visitor's next appointment (theirs or one they booked for someone).
    const [next] = patient
      ? await q.query<{ id: string; slot_date: string; start_time: string; centre: string; centre_hi: string | null; service: string; service_hi: string | null; person: string; lat: number | null; lon: number | null }>(
          `select a.id, a.slot_date::text, a.start_time::text, h.name as centre, h.name_hi as centre_hi, s.name as service, s.name_hi as service_hi,
                  p.full_name as person, h.latitude as lat, h.longitude as lon
             from public.appointments a
             join public.patients p on p.id = a.patient_id
             join public.health_centres h on h.id = a.facility_id
             join public.services s on s.id = a.service_id
            where a.status = 'confirmed' and (p.id = $1 or p.booked_by = $1)
              and (a.slot_date + a.start_time) > (now() at time zone 'Asia/Kolkata')
            order by a.slot_date, a.start_time limit 1`,
          [patient.id],
        )
      : [];
    return { services, stats, next };
  });

  return (
    <div className="space-y-10">
      <section className="grid gap-8 rounded-2xl bg-navy-900 px-6 py-10 text-white sm:px-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-center">
        <div>
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{t("site.home.title")}</h1>
        <p className="mt-3 max-w-xl text-[16px] text-slate-200">{t("site.home.body")}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/book" className={tealCta}>{t("site.home.cta")}</Link>
          <Link href={patient ? "/patient" : "/signup"} className={secondaryCta}>
            {t(patient ? "site.nav.mine" : "site.home.ctaSignUp")}
          </Link>
        </div>
        <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-3 border-t border-white/15 pt-5">
          {([
            [stats.centres, t("site.home.statCentres")],
            [services.length, t("site.home.statServices")],
            [stats.seats, t("site.home.statSeats")],
          ] as const).map(([n, label]) => (
            <div key={label} className="flex flex-row-reverse items-baseline gap-2">
              <dt className="text-[14px] text-slate-300">{label}</dt>
              <dd className="tabular text-2xl font-semibold">{formatNumber(n)}</dd>
            </div>
          ))}
        </dl>
        </div>
        <div className="text-ink">
          <h2 className="mb-2 text-[14px] font-medium text-slate-200">{t("site.map.title")}</h2>
          <CentresMap compact />
        </div>
      </section>

      {next && (
        <section aria-labelledby="next-appt" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-teal-200 bg-teal-50 px-5 py-4">
          <div>
            <h2 id="next-appt" className="text-[13px] font-semibold tracking-wide text-teal-800 uppercase">{t("site.home.nextTitle")}</h2>
            <p className="mt-1 text-lg font-semibold">
              {formatDay(next.slot_date, locale)} · {next.start_time.slice(0, 5)}
            </p>
            <p className="text-[14px] text-ink-muted">
              {localName({ name: next.service, name_hi: next.service_hi }, locale)} · {localName({ name: next.centre, name_hi: next.centre_hi }, locale)}
              {patient && next.person !== patient.full_name ? ` · ${t("site.home.nextFor", { name: next.person })}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/patient/slip/${next.id}`} className={tealCta}>{t("site.home.nextSlip")}</Link>
            {next.lat !== null && (
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${next.lat},${next.lon}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-lg border border-teal-300 bg-white px-4 font-medium text-teal-800 hover:bg-teal-100"
              >
                {t("site.map.directions")}
              </a>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="services">
        <h2 id="services" className="text-xl font-semibold">{t("site.home.servicesTitle")}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {services.map((s) => {
            const Icon = ICONS[s.code] ?? HeartPulse;
            return (
              <li key={s.id}>
                <Link href={`/book?service=${s.id}`} className={`${rowCard} flex h-full items-start gap-3`}>
                  <Icon className={`mt-0.5 size-5 shrink-0 ${s.is_emergency ? "text-red-600" : "text-teal-700"}`} aria-hidden />
                  <span>
                    <span className="block font-medium">{localName(s, locale)}</span>
                    <span className="block text-[13px] text-ink-muted">
                      {s.is_emergency ? t("site.emergencyBar") : t("site.home.minutes", { n: s.avg_consult_minutes })}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="schemes-promo" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-5">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
            <BadgeIndianRupee className="size-6" aria-hidden />
          </span>
          <div>
            <h2 id="schemes-promo" className="text-[17px] font-semibold">{t("site.schemes.homeTitle")}</h2>
            <p className="mt-0.5 text-[14px] text-ink-muted">{t("site.schemes.homeBody")}</p>
          </div>
        </div>
        <Link href="/schemes" className={secondaryCta}>{t("site.schemes.homeCta")}</Link>
      </section>

      <section aria-labelledby="how">
        <h2 id="how" className="text-xl font-semibold">{t("site.home.howTitle")}</h2>
        <ol className="mt-4 grid gap-6 sm:grid-cols-3">
          {([1, 2, 3] as const).map((n) => (
            <li key={n} className="flex gap-3">
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-teal-100 font-semibold text-teal-700">{n}</span>
              <span>
                <span className="block font-medium">{t(`site.home.how${n}`)}</span>
                <span className="block text-[14px] text-ink-muted">{t(`site.home.how${n}Body`)}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
