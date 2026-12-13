import Link from "next/link";
import { redirect } from "next/navigation";
import { Activity, Baby, HeartPulse, Scan, ShieldPlus, Siren, Stethoscope, Syringe, TestTube, type LucideIcon } from "lucide-react";
import { CentresMap } from "@/components/public/centres-map";
import { rowCard, secondaryCta, tealCta } from "@/components/public/ui";
import { getCurrentUser } from "@/lib/auth/user";
import { getCurrentPatient } from "@/lib/booking/current";
import { listServices } from "@/lib/booking/service";
import { bookingDates, ensureSlotsDaily } from "@/lib/booking/slots";
import { withSystem } from "@/lib/db";
import { formatNumber, localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

const ICONS: Record<string, LucideIcon> = {
  "SVC-OPD": Stethoscope, "SVC-ANC": Baby, "SVC-IMM": Syringe, "SVC-NCD": Activity, "SVC-TB": TestTube,
  "SVC-SPEC": ShieldPlus, "SVC-XRAY": Scan, "SVC-EMG": Siren,
};

export default async function Home() {
  if (await getCurrentUser()) redirect("/dashboard");
  const { t, locale } = await getI18n();
  const patient = await getCurrentPatient();
  const dates = bookingDates();
  const { services, stats } = await withSystem(async (q) => {
    await ensureSlotsDaily(q);
    const services = await listServices(q);
    const [stats] = await q.query<{ centres: number; seats: number }>(
      `select (select count(*)::int from public.health_centres where operational_status <> 'non_operational') as centres,
              (select coalesce(sum(capacity - allocated), 0)::int from public.appointment_slots
                where is_active and slot_date > $1::date and slot_date <= $2::date) as seats`,
      [dates[0], dates[dates.length - 1]],
    );
    return { services, stats };
  });

  return (
    <div className="space-y-10">
      <section className="grid gap-8 rounded-2xl bg-navy-900 px-6 py-10 text-white sm:px-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-center">
        <div>
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{t("site.home.title")}</h1>
        <p className="mt-3 max-w-xl text-[16px] text-slate-200">{t("site.home.body")}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/book" prefetch={false} className={tealCta}>{t("site.home.cta")}</Link>
          <Link href={patient ? "/patient" : "/signup"} prefetch={false} className={secondaryCta}>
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

      <section aria-labelledby="services">
        <h2 id="services" className="text-xl font-semibold">{t("site.home.servicesTitle")}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {services.map((s) => {
            const Icon = ICONS[s.code] ?? HeartPulse;
            return (
              <li key={s.id}>
                <Link href={`/book?service=${s.id}`} prefetch={false} className={`${rowCard} flex h-full items-start gap-3`}>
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
