"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2 } from "lucide-react";
import { addPersonAction, resetPasswordAction, setEmailAction, signInAction, signUpAction, saveLocationAction } from "@/app/actions/booking";
import { bigInput, primaryCta } from "@/components/public/ui";
import { Field } from "@/components/ui/form";
import { Notice } from "@/components/ui/primitives";
import type { ActionResult } from "@/lib/actions/result";
import { useI18n } from "@/lib/i18n/client";

/** Submit state shared by the account forms. */
function useSubmit<T>(action: (v: Record<string, unknown>) => Promise<ActionResult<T>>, onDone: (data: T | undefined) => void) {
  const { tx } = useI18n();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (values: Record<string, unknown>) =>
    start(async () => {
      setFields({});
      setError(null);
      try {
        const r = await action(values);
        if (r.ok) return onDone(r.data);
        setFields(r.fieldErrors ?? {});
        setError(r.error.includes(".") ? r.error : `errors.${r.error}`);
      } catch {
        setError("errors.UNKNOWN");
      }
    });
  return { submit, fields, error: error && tx(error), pending };
}

export function SignUpForm({ localities, next }: { localities: { value: string; name: string; group: string }[]; next: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const [v, setV] = useState({ fullName: "", phone: "", email: "", password: "", locality: "", consent: false });
  const [district, setDistrict] = useState("");
  const districts = [...new Set(localities.map((l) => l.group))];
  const blocks = localities.filter((l) => l.group === district);
  const [done, setDone] = useState<{ patientCode: string; pin: string } | null>(null);
  const { submit, fields, error, pending } = useSubmit<{ patientCode: string; pin: string }>(signUpAction, (d) => {
    if (d) setDone(d);
  });

  if (done) {
    return (
      <div className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-emerald-800" role="status">
          <CheckCircle2 className="size-6" aria-hidden /> {t("site.account.doneTitle")}
        </h2>
        <p className="text-[14px]">{t("site.account.doneBody")}</p>
        <dl className="grid gap-3 sm:grid-cols-2">
          {([[t("patient.patientId"), done.patientCode], [t("patient.pin"), done.pin]] as const).map(([k, val]) => (
            <div key={k} className="rounded-lg border border-line bg-slate-50 p-3">
              <dt className="text-[13px] text-ink-muted">{k}</dt>
              <dd className="font-mono text-lg font-semibold tracking-wider">{val}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          className={`${primaryCta} w-full`}
          onClick={() => {
            router.push(next);
            router.refresh();
          }}
        >
          {t("site.account.doneContinue")}
        </button>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit({ ...v, key });
      }}
    >
      <Field label={t("patient.name")} htmlFor="a-name" error={fields.fullName}>
        <input id="a-name" className={bigInput} autoComplete="name" value={v.fullName} aria-invalid={!!fields.fullName} onChange={(e) => setV({ ...v, fullName: e.target.value })} />
      </Field>
      <Field label={t("site.account.phone")} htmlFor="a-phone" hint={t("site.account.phoneHint")} error={fields.phone}>
        <input id="a-phone" className={bigInput} type="tel" inputMode="tel" autoComplete="tel" value={v.phone} aria-invalid={!!fields.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
      </Field>
      <Field label={t("site.account.email")} htmlFor="a-email" hint={t("site.account.emailHint")} error={fields.email}>
        <input id="a-email" className={bigInput} type="email" inputMode="email" autoComplete="email" value={v.email} aria-invalid={!!fields.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
      </Field>
      <Field label={t("site.account.password")} htmlFor="a-pass" hint={t("site.account.passwordHint")} error={fields.password}>
        <input id="a-pass" className={bigInput} type="password" autoComplete="new-password" value={v.password} aria-invalid={!!fields.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
      </Field>
      <Field label={t("site.book.district")} htmlFor="a-district" error={!district ? fields.locality : undefined}>
        <select
          id="a-district"
          className={bigInput}
          value={district}
          aria-invalid={!!fields.locality && !district}
          onChange={(e) => {
            setDistrict(e.target.value);
            setV({ ...v, locality: "" });
          }}
        >
          <option value="">{t("site.account.selectDistrict")}</option>
          {districts.map((d) => (
            <option key={d} value={d}>
              {d === "demo" ? t("site.book.demoDistrict") : d}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("site.account.locality")} htmlFor="a-loc" hint={t("site.account.localityHint")} error={district ? fields.locality : undefined}>
        <select id="a-loc" className={bigInput} value={v.locality} disabled={!district} aria-invalid={!!fields.locality && !!district} onChange={(e) => setV({ ...v, locality: e.target.value })}>
          <option value="">{t("site.account.selectBlock")}</option>
          {blocks.map((l) => (
            <option key={l.value} value={l.value}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <div>
        <label className="flex items-start gap-2.5 text-[14px]">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand-600" checked={v.consent} onChange={(e) => setV({ ...v, consent: e.target.checked })} />
          {t("site.account.consent")}
        </label>
        <Link href="/privacy" target="_blank" className="ml-7 text-[13px] text-brand-700 underline">
          {t("site.account.readPrivacy")}
        </Link>
        {fields.consent && (
          <p role="alert" className="ml-7 text-xs font-medium text-red-700">
            {t("site.account.consentNeeded")}
          </p>
        )}
      </div>
      {error && <Notice tone="critical">{error}</Notice>}
      <button type="submit" disabled={pending} className={`${primaryCta} w-full`}>
        {pending ? t("common.submitting") : t("site.account.submit")}
      </button>
    </form>
  );
}

export function SignInForm({ next }: { next: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ phone: "", password: "" });
  const { submit, error, pending } = useSubmit(signInAction, () => {
    router.push(next);
    router.refresh();
  });
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(v);
      }}
    >
      <Field label={t("site.account.phone")} htmlFor="s-phone">
        <input id="s-phone" className={bigInput} type="tel" inputMode="tel" autoComplete="username" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
      </Field>
      <Field label={t("site.account.password")} htmlFor="s-pass">
        <input id="s-pass" className={bigInput} type="password" autoComplete="current-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
      </Field>
      {error && <Notice tone="critical">{error}</Notice>}
      <button type="submit" disabled={pending} className={`${primaryCta} w-full`}>
        {pending ? t("common.loading") : t("site.nav.signIn")}
      </button>
      <Link href="/forgot" className="inline-block text-[14px] text-brand-700 underline">
        {t("site.account.forgot")}
      </Link>
    </form>
  );
}

export function ForgotForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ patientCode: "", pin: "", password: "" });
  const { submit, fields, error, pending } = useSubmit(resetPasswordAction, () => {
    router.push("/patient");
    router.refresh();
  });
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(v);
      }}
    >
      <Field label={t("patient.patientId")} htmlFor="f-code" error={fields.patientCode}>
        <input id="f-code" className={`${bigInput} font-mono uppercase`} placeholder="SHG-XXXXXXXX" autoComplete="username" value={v.patientCode} onChange={(e) => setV({ ...v, patientCode: e.target.value })} />
      </Field>
      <Field label={t("patient.pin")} htmlFor="f-pin" error={fields.pin}>
        <input id="f-pin" className={`${bigInput} font-mono`} type="password" inputMode="numeric" maxLength={6} autoComplete="off" value={v.pin} onChange={(e) => setV({ ...v, pin: e.target.value })} />
      </Field>
      <Field label={t("site.account.newPassword")} htmlFor="f-pass" hint={t("site.account.passwordHint")} error={fields.password}>
        <input id="f-pass" className={bigInput} type="password" autoComplete="new-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
      </Field>
      {error && <Notice tone="critical">{error}</Notice>}
      <button type="submit" disabled={pending} className={`${primaryCta} w-full`}>
        {pending ? t("common.submitting") : t("site.account.reset")}
      </button>
    </form>
  );
}

/** Add someone else to book for: their name and their own mobile number. */
export function AddPersonForm({ base }: { base: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ fullName: "", phone: "", consent: false });
  const { submit, fields, error, pending } = useSubmit<{ personId: string }>(addPersonAction, (d) => {
    if (d) router.push(`${base}${base.includes("?") ? "&" : "?"}for=${d.personId}`);
  });
  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(v);
      }}
    >
      <Field label={t("site.book.otherName")} htmlFor="o-name" error={fields.fullName}>
        <input id="o-name" className={bigInput} autoComplete="off" value={v.fullName} aria-invalid={!!fields.fullName} onChange={(e) => setV({ ...v, fullName: e.target.value })} />
      </Field>
      <Field label={t("site.book.otherPhone")} htmlFor="o-phone" hint={t("site.book.otherPhoneHint")} error={fields.phone}>
        <input id="o-phone" className={bigInput} type="tel" inputMode="tel" autoComplete="off" value={v.phone} aria-invalid={!!fields.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
      </Field>
      <label className="flex items-start gap-2.5 text-[14px]">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand-600" checked={v.consent} onChange={(e) => setV({ ...v, consent: e.target.checked })} />
        {t("site.book.otherConsent")}
      </label>
      {fields.consent && (
        <p role="alert" className="ml-7 text-xs font-medium text-red-700">
          {t("site.account.consentNeeded")}
        </p>
      )}
      {error && <Notice tone="critical">{error}</Notice>}
      <button type="submit" disabled={pending} className={primaryCta}>
        {pending ? t("common.submitting") : t("site.book.otherContinue")}
      </button>
    </form>
  );
}

/** Optional email on the account. Empty removes it. */
export function EmailForm({ current }: { current: string | null }) {
  const { t, tx } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState(current ?? "");
  const [saved, setSaved] = useState<string | null>(null);
  const { submit, fields, error, pending } = useSubmit(setEmailAction, () => {
    setSaved(email.trim() ? "site.account.emailSaved" : "site.account.emailRemoved");
    router.refresh();
  });
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(null);
        submit({ email });
      }}
    >
      <Field className="min-w-0 flex-1" label={t("site.account.email")} htmlFor="p-email" hint={t("site.account.emailHint")} error={fields.email}>
        <input id="p-email" className={bigInput} type="email" inputMode="email" autoComplete="email" value={email} aria-invalid={!!fields.email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <button type="submit" disabled={pending} className={primaryCta}>
        {pending ? t("common.submitting") : t("common.save")}
      </button>
      {error && <Notice tone="critical" className="w-full">{error}</Notice>}
      {saved && <p role="status" className="w-full text-[13px] text-emerald-800">{tx(saved)}</p>}
    </form>
  );
}

/** Use the phone's GPS for "nearest" (rounded to about 100 m on the server). */
export function UseLocationButton() {
  const { t, tx } = useI18n();
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const locate = () => {
    setMsg(null);
    if (!navigator.geolocation) return setMsg("site.book.noGps");
    navigator.geolocation.getCurrentPosition(
      (p) =>
        start(async () => {
          const r = await saveLocationAction({ lat: p.coords.latitude, lon: p.coords.longitude });
          if (r.ok) router.refresh();
          else setMsg(r.error.includes(".") ? r.error : `errors.${r.error}`);
        }),
      () => setMsg("site.book.noGps"),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 300_000 },
    );
  };
  return (
    <div>
      <button type="button" onClick={locate} disabled={pending} className="font-medium text-brand-700 underline">
        {pending ? t("common.submitting") : t("site.book.useGps")}
      </button>
      {msg && <p role="alert" className="text-[13px] text-red-700">{tx(msg)}</p>}
    </div>
  );
}
