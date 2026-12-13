import type { Metadata } from "next";
import Link from "next/link";
import { LocateFixed, MapPin, Phone, Users } from "lucide-react";
import { AddPersonForm, UseLocationButton } from "@/components/public/account-forms";
import { dangerCta, primaryCta, rowCard, secondaryCta } from "@/components/public/ui";
import { Card, CardBody, EmptyState, Notice, PageHeader, cn } from "@/components/ui/primitives";
import { getCurrentPatient } from "@/lib/booking/current";
import {
  bookablePerson, changeableAppointment, listBookedPeople, listCentres, listDistricts, listServices, listSlots, nearestAvailable,
} from "@/lib/booking/service";
import { bookingDates, ensureCentreSlots, ensureSlotsDaily } from "@/lib/booking/slots";
import { withSystem } from "@/lib/db";
import { formatDay, formatShortDay, localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";
import { ConfirmBooking } from "./confirm";

export const metadata: Metadata = { title: "Book an appointment" };

// Every choice lives in the URL, so Back works, a step can be bookmarked, and
// the booking survives signing in half-way through.
export default async function BookPage({ searchParams }: PageProps<"/book">) {
  const sp = (await searchParams) as Record<string, string | undefined>;
  const { t, locale } = await getI18n();
  const patient = await getCurrentPatient();
  const from = patient?.latitude != null && patient.longitude != null ? { lat: patient.latitude, lon: patient.longitude } : null;

  const isId = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v);
  const mode = sp.mode === "nearest" || sp.mode === "choose" ? sp.mode : null;
  const { services, service, centres, centre, slots, changing, districts, person, people, suggestion } = await withSystem(async (q) => {
    await ensureSlotsDaily(q);
    const changing = patient && isId(sp.change) ? await changeableAppointment(q, patient.id, sp.change!) : null;
    // Who the appointment is for: the account holder, or someone they book for.
    const person = !patient ? null : changing ? await bookablePerson(q, patient.id, changing.patient_id) : isId(sp.for) ? await bookablePerson(q, patient.id, sp.for!) : null;
    const people = patient && mode === "choose" && !person && !changing ? await listBookedPeople(q, patient.id) : [];
    const services = await listServices(q);
    const service = services.find((s) => s.id === (sp.service ?? changing?.service_id)) ?? null;
    const centres = service ? await listCentres(q, service.id, from) : [];
    const centre = centres.find((c) => c.id === sp.centre) ?? null;
    if (centre?.is_directory && !service?.is_emergency) await ensureCentreSlots(q, centre.id);
    const slots = service && centre && !service.is_emergency ? await listSlots(q, service.id, centre.id) : [];
    const districts = service && !centre ? await listDistricts(q) : [];
    const suggestion = mode === "nearest" && from && service && !service.is_emergency && !centre ? await nearestAvailable(q, service.id, from) : null;
    return { services, service, centres, centre, slots, changing, districts, person, people, suggestion };
  });
  // Over 1,600 centres: show one district, or the nearest ones, never all.
  const district = districts.find((d) => d.id === sp.district) ?? null;
  const shown = district
    ? centres.filter((c) => c.district_id === district.id)
    : from
      ? centres.slice(0, 15)
      : centres.filter((c) => !c.is_directory);
  const slot = slots.find((s) => s.id === sp.slot && s.left > 0 && s.id !== changing?.slot_id) ?? null;

  const forId = person && person.id !== patient?.id ? person.id : undefined;
  const url = (p: { service?: string; centre?: string; date?: string; slot?: string; mode?: string; for?: string }) => {
    const all = { mode: mode ?? undefined, for: forId, ...p, change: changing?.id };
    const u = new URLSearchParams(Object.entries(all).filter(([, v]) => v) as [string, string][]);
    return u.size ? `/book?${u}` : "/book";
  };
  const signInFirst = (next: string) => (
    <Card>
      <CardBody className="space-y-3">
        <p className="text-[14px]">{t("site.book.needAccount")}</p>
        <div className="flex flex-wrap gap-3">
          {(["signup", "signin"] as const).map((k) => (
            <Link key={k} className={k === "signup" ? primaryCta : secondaryCta} href={`/${k}?next=${encodeURIComponent(next)}`}>
              {t(k === "signup" ? "site.nav.signUp" : "site.nav.signIn")}
            </Link>
          ))}
        </div>
      </CardBody>
    </Card>
  );
  const masked = (phone: string) => `••••••${phone.slice(-4)}`;
  const forBanner = forId && person && (
    <Notice tone="info" className="mb-4">
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{t("site.book.bookingFor", { name: person.full_name, phone: masked(person.phone) })}</span>
        {!changing && (
          <Link href={url({ mode: "choose", for: "", service: service?.id })} className="font-medium underline">
            {t("site.book.changePerson")}
          </Link>
        )}
      </span>
    </Notice>
  );

  // Start: two ways to book.
  if (!mode && !service && !sp.centre && !changing) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={t("site.book.title")} subtitle={t("site.book.startBody")} />
        <ul className="grid gap-4 sm:grid-cols-2">
          {([
            ["nearest", LocateFixed, "site.book.modeNearest", "site.book.modeNearestBody"],
            ["choose", Users, "site.book.modeChoose", "site.book.modeChooseBody"],
          ] as const).map(([m, Icon, title, body]) => (
            <li key={m}>
              <Link href={`/book?mode=${m}`} className={cn(rowCard, "flex h-full flex-col gap-2 p-5")}>
                <Icon className="size-7 text-teal-700" aria-hidden />
                <span className="text-[17px] font-semibold">{t(title)}</span>
                <span className="text-[14px] text-ink-muted">{t(body)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[13px] text-ink-muted">{t("site.book.oneRule")}</p>
      </div>
    );
  }

  // "Choose the place": first, who is it for?
  if (mode === "choose" && !person && !changing) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <PageHeader title={t("site.book.whoTitle")} />
        {!patient ? (
          signInFirst("/book?mode=choose")
        ) : (
          <>
            <ul className="space-y-3">
              <li>
                <Link href={url({ for: patient.id, service: sp.service, centre: sp.centre })} className={cn(rowCard, "block")}>
                  <span className="block font-medium">{t("site.book.myself")}</span>
                  <span className="text-[13px] text-ink-muted">{patient.full_name}</span>
                </Link>
              </li>
              {people.map((p) => (
                <li key={p.id}>
                  <Link href={url({ for: p.id, service: sp.service, centre: sp.centre })} className={cn(rowCard, "block")}>
                    <span className="block font-medium">{p.full_name}</span>
                    <span className="text-[13px] text-ink-muted">{masked(p.phone)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Card>
              <CardBody>
                <h2 className="mb-3 text-[16px] font-semibold">{t("site.book.someoneElse")}</h2>
                <AddPersonForm base={url({ service: sp.service, centre: sp.centre })} />
              </CardBody>
            </Card>
          </>
        )}
      </div>
    );
  }

  // "Nearest available": after the service, suggest the closest open seat.
  if (mode === "nearest" && service && !service.is_emergency && !centre) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <PageHeader title={t("site.book.modeNearest")} />
        {forBanner}
        {!patient ? (
          signInFirst(url({ service: service.id }))
        ) : (
          <>
            <dl className="divide-y divide-line rounded-xl border border-line bg-white px-4">
              <div className="flex items-center gap-3 py-2.5 text-[14px]">
                <dt className="w-28 shrink-0 text-ink-muted">{t("site.book.service")}</dt>
                <dd className="flex flex-1 items-center justify-between gap-3 font-medium">
                  {localName(service, locale)}
                  <Link href={url({})} className="font-normal text-brand-700 underline">{t("site.book.change")}</Link>
                </dd>
              </div>
              <div className="flex items-center gap-3 py-2.5 text-[14px]">
                <dt className="w-28 shrink-0 text-ink-muted">{t("site.book.from")}</dt>
                <dd className="flex flex-1 flex-wrap items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <MapPin className="size-4 text-ink-muted" aria-hidden />
                    {patient.location_source === "device" ? t("site.book.fromGps") : (patient.address_text ?? t("site.book.fromAccount"))}
                  </span>
                  <UseLocationButton />
                </dd>
              </div>
            </dl>
            {suggestion ? (
              <Card>
                <CardBody className="space-y-4">
                  <div>
                    <p className="text-[13px] font-medium uppercase tracking-wide text-teal-700">{t("site.book.nearestFound")}</p>
                    <p className="mt-1 text-xl font-semibold">{localName(suggestion.centre, locale)}</p>
                    <p className="text-[14px] text-ink-muted">
                      {t(suggestion.centre.facility_type === "CHC" ? "site.centres.chc" : "site.centres.phc")}
                      {suggestion.centre.block && `, ${suggestion.centre.block}`}, {suggestion.centre.district}
                      {suggestion.centre.km !== null && ` · ${t("site.book.km", { n: suggestion.centre.km })}`}
                    </p>
                    <p className="mt-2 text-[16px] font-medium">
                      {formatDay(suggestion.slot.slot_date, locale)}, {suggestion.slot.start_time.slice(0, 5)}
                      <span className="ml-2 text-[13px] font-normal text-emerald-800">{t("site.book.left", { n: suggestion.slot.left })}</span>
                    </p>
                  </div>
                  <ConfirmBooking
                    slotId={suggestion.slot.id}
                    backHref={url({ mode: "choose", for: forId ?? patient.id, service: service.id, centre: suggestion.centre.id })}
                    forId={forId}
                  />
                  <Link href={url({ mode: "choose", for: forId ?? patient.id, service: service.id })} className="block text-[14px] font-medium text-brand-700 underline">
                    {t("site.book.pickAnother")}
                  </Link>
                </CardBody>
              </Card>
            ) : (
              <EmptyState title={t("site.book.nearestNone")} />
            )}
          </>
        )}
      </div>
    );
  }

  if (service?.is_emergency) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Notice tone="critical">
          <h1 className="text-base font-semibold">{t("site.book.emergencyTitle")}</h1>
          <p className="mt-1 text-sm">{t("site.book.emergencyBody")}</p>
        </Notice>
        <a href="tel:108" className={dangerCta}>
          <Phone className="size-5" aria-hidden /> 108
        </a>
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {centres.slice(0, 10).map((c) => (
            <li key={c.id} className="flex justify-between gap-3 px-4 py-3 text-[14px]">
              <span className="font-medium">{localName(c, locale)}</span>
              {c.km !== null && <span className="text-ink-muted">{t("site.book.km", { n: c.km })}</span>}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const step = !service ? 1 : !centre ? 2 : !slot ? 3 : 4;
  const steps = [t("site.book.stepService"), t("site.book.stepCentre"), t("site.book.stepTime"), t("site.book.stepConfirm")];
  const dates = bookingDates();
  const date = dates.includes(sp.date ?? "") ? sp.date! : (slots.find((s) => s.left > 0)?.slot_date ?? dates[0]);
  const daySlots = slots.filter((s) => s.slot_date === date);
  const weekdayName = (d: string) =>
    new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const dayLabel = (d: string) => (d === dates[0] ? t("site.book.today") : d === dates[1] ? t("site.book.tomorrow") : weekdayName(d));
  const timeUrl = (extra: { date?: string; slot?: string }) => url({ service: service?.id, centre: centre?.id, ...extra });

  const chosen: { label: string; value: string; href: string }[] = [];
  if (service) chosen.push({ label: t("site.book.service"), value: localName(service, locale), href: url({ centre: centre?.id }) });
  if (centre) chosen.push({ label: t("site.book.centre"), value: localName(centre, locale), href: url({ service: service?.id }) });
  if (slot) {
    chosen.push({
      label: t("site.book.when"),
      value: `${weekdayName(slot.slot_date)}, ${formatDay(slot.slot_date, locale)}, ${slot.start_time.slice(0, 5)}`,
      href: timeUrl({ date: slot.slot_date }),
    });
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t(changing ? "site.book.changeTitle" : "site.book.title")} />
      {forBanner}
      {changing && (
        <Notice tone="info" className="mb-4">
          {t("site.book.changing", {
            code: changing.appointment_code,
            when: `${formatDay(changing.slot_date, locale)}, ${changing.start_time.slice(0, 5)}`,
          })}
        </Notice>
      )}
      <ol aria-label={t("site.book.progress")} className="mb-6 grid grid-cols-4 gap-2 text-[12px] sm:text-[13px]">
        {steps.map((label, i) => (
          <li
            key={label}
            aria-current={i + 1 === step ? "step" : undefined}
            className={cn("border-t-4 pt-1.5", i + 1 <= step ? "border-teal-600 font-medium text-ink" : "border-line text-ink-muted")}
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {chosen.length > 0 && (
        <dl className="mb-6 divide-y divide-line rounded-xl border border-line bg-white px-4">
          {chosen.map((c) => (
            <div key={c.label} className="flex items-center gap-3 py-2.5 text-[14px]">
              <dt className="w-28 shrink-0 text-ink-muted">{c.label}</dt>
              <dd className="flex min-w-0 flex-1 items-center justify-between gap-3 font-medium">
                {c.value}
                <Link href={c.href} className="shrink-0 font-normal text-brand-700 underline" aria-label={`${t("site.book.change")}: ${c.label}`}>
                  {t("site.book.change")}
                </Link>
              </dd>
            </div>
          ))}
          {slot && patient && (
            <div className="flex items-center gap-3 py-2.5 text-[14px]">
              <dt className="w-28 shrink-0 text-ink-muted">{t("site.book.patient")}</dt>
              <dd className="font-medium">{person?.full_name ?? patient.full_name}</dd>
            </div>
          )}
        </dl>
      )}

      {step === 1 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("site.book.chooseService")}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {services.map((s) => (
              <li key={s.id}>
                <Link href={url({ service: s.id, centre: sp.centre })} className={cn(rowCard, "block font-medium", s.is_emergency && "text-red-700")}>
                  {localName(s, locale)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {step === 2 && (
        <section>
          <h2 className="text-lg font-semibold">{t("site.book.chooseCentre")}</h2>
          {from && !district && <p className="mt-1 text-[13px] text-ink-muted">{t("site.book.nearNote")}</p>}
          <form action="/book" className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="service" value={service?.id} />
            {changing && <input type="hidden" name="change" value={changing.id} />}
            {mode && <input type="hidden" name="mode" value={mode} />}
            {forId && <input type="hidden" name="for" value={forId} />}
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] font-medium">
              {t("site.book.district")}
              <select name="district" defaultValue={district?.id ?? ""} className="h-11 rounded-lg border border-line bg-white px-3 text-[15px] font-normal">
                <option value="">{from ? t("site.book.nearest") : t("site.book.demoDistrict")}</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {localName(d, locale)} ({d.centres})
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={secondaryCta}>
              {t("site.book.show")}
            </button>
          </form>
          {shown.length === 0 ? (
            <EmptyState title={t("site.book.noCentres")} />
          ) : (
            <ul className="mt-3 space-y-3">
              {shown.map((c) => (
                <li key={c.id}>
                  <Link href={url({ service: service?.id, centre: c.id })} className={cn(rowCard, "flex flex-wrap items-baseline justify-between gap-x-4")}>
                    <span>
                      <span className="block font-medium">{localName(c, locale)}</span>
                      <span className="text-[13px] text-ink-muted">
                        {t(c.facility_type === "CHC" ? "site.centres.chc" : "site.centres.phc")}
                        {c.block && `, ${c.block}`}
                        {c.km !== null && `, ${t("site.book.km", { n: c.km })}`}
                      </span>
                    </span>
                    <span className={cn("text-[13px] font-medium", c.seats !== 0 ? "text-emerald-800" : "text-ink-muted")}>
                      {c.seats === null ? t("site.book.seeTimes") : c.seats > 0 ? t("site.book.seats", { n: c.seats }) : t("site.book.noSeats")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {step === 3 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("site.book.chooseTime")}</h2>
          {sp.slot && (
            <Notice tone="warning" className="mb-3">
              {t("errors.SLOT_UNAVAILABLE")}
            </Notice>
          )}
          <nav aria-label={t("site.book.when")} className="-mx-1 flex gap-2 overflow-x-auto p-1">
            {dates.map((d) => {
              const open = slots.some((s) => s.slot_date === d && s.left > 0);
              return (
                <Link
                  key={d}
                  href={timeUrl({ date: d })}
                  scroll={false}
                  aria-current={d === date ? "date" : undefined}
                  className={cn(
                    "min-w-[84px] shrink-0 rounded-lg border px-3 py-2 text-center text-[13px]",
                    d === date ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white hover:border-brand-500",
                    !open && d !== date && "text-ink-muted",
                  )}
                >
                  <span className="block">{dayLabel(d)}</span>
                  <span className="block font-semibold">{formatShortDay(d, locale)}</span>
                </Link>
              );
            })}
          </nav>
          {daySlots.length === 0 ? (
            <p className="mt-4 rounded-lg border border-line bg-white p-4 text-[14px]">{t("site.book.noTimes")}</p>
          ) : (
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {daySlots.map((s) => (
                <li key={s.id}>
                  {s.id === changing?.slot_id ? (
                    <div className="rounded-xl border-2 border-brand-500 bg-brand-50 p-4 text-center">
                      <span className="tabular block text-lg font-semibold">{s.start_time.slice(0, 5)}</span>
                      <span className="text-[13px] text-brand-700">{t("site.book.currentTime")}</span>
                    </div>
                  ) : s.left > 0 ? (
                    <Link href={timeUrl({ date: s.slot_date, slot: s.id })} className={cn(rowCard, "block text-center")}>
                      <span className="tabular block text-lg font-semibold">{s.start_time.slice(0, 5)}</span>
                      <span className="text-[13px] text-emerald-800">{t("site.book.left", { n: s.left })}</span>
                    </Link>
                  ) : (
                    <div className="rounded-xl border border-line bg-slate-100 p-4 text-center text-ink-muted">
                      <span className="tabular block text-lg line-through">{s.start_time.slice(0, 5)}</span>
                      <span className="text-[13px]">{t("site.book.full")}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {slot && (
        <Card>
          <CardBody className="space-y-4">
            {patient ? (
              <ConfirmBooking slotId={slot.id} backHref={timeUrl({ date: slot.slot_date })} replaceId={changing?.id} forId={forId} />
            ) : (
              <>
                <p className="text-[14px]">{t("site.book.needAccount")}</p>
                <div className="flex flex-wrap gap-3">
                  {(["signup", "signin"] as const).map((k) => (
                    <Link
                      key={k}
                      className={k === "signup" ? primaryCta : secondaryCta}
                      href={`/${k}?next=${encodeURIComponent(timeUrl({ date: slot.slot_date, slot: slot.id }))}`}
                    >
                      {t(k === "signup" ? "site.nav.signUp" : "site.nav.signIn")}
                    </Link>
                  ))}
                </div>
              </>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}
