"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { loginAction } from "@/app/actions/auth";
import { useI18n } from "@/lib/i18n/client";
import { inputClass } from "@/components/ui/form";
import { Notice } from "@/components/ui/primitives";
import type { Role } from "@/lib/auth/permissions";

export interface LoginAccount {
  email: string;
  role: Role;
  label: string;
  detail: string | null;
}

export function LoginForm({
  districts,
  district,
  accounts,
  demoPassword,
}: {
  districts: { id: string; name: string; real: boolean }[];
  district: string;
  accounts: LoginAccount[];
  demoPassword: string | null;
}) {
  const { t, tx } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [switching, startSwitch] = useTransition();

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? accounts.filter((a) => `${a.label} ${a.detail ?? ""} ${a.email}`.toLowerCase().includes(s)) : accounts;
  }, [accounts, search]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      // On success the action redirects; a returned value means failure.
      const res = await loginAction({ email, password });
      if (res && !res.ok) setError(res.error);
    });
  };

  const demoDistricts = districts.filter((d) => !d.real);
  const realDistricts = districts.filter((d) => d.real);

  return (
    <>
      <div className="mt-6 flex flex-col gap-1">
        <label htmlFor="district" className="text-[13px] font-medium">
          {t("login.pickDistrict")}
        </label>
        <select
          id="district"
          className={inputClass}
          value={district}
          disabled={switching}
          onChange={(e) => {
            setSearch("");
            const v = e.target.value;
            startSwitch(() => router.replace(v ? `/login?district=${v}` : "/login", { scroll: false }));
          }}
        >
          <option value="">{t("login.chooseDistrict")}</option>
          {realDistricts.length > 0 && (
            <optgroup label={t("login.mpDistricts")}>
              {realDistricts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </optgroup>
          )}
          <optgroup label={t("login.demoDistricts")}>
            {demoDistricts.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </optgroup>
        </select>
      </div>

      {district && (
        <div className="mt-3 rounded-xl border border-line">
          {accounts.length > 8 && (
            <div className="border-b border-line p-2">
              <input
                type="search"
                aria-label={t("login.searchCentres")}
                placeholder={t("login.searchCentres")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={inputClass}
              />
            </div>
          )}
          <ul className="max-h-64 space-y-1 overflow-y-auto p-2" aria-busy={switching}>
            {shown.map((a) => (
              <li key={a.email}>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(a.email);
                    if (demoPassword) setPassword(demoPassword);
                  }}
                  aria-pressed={email === a.email}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left hover:border-brand-200 hover:bg-brand-50 ${email === a.email ? "border-brand-300 bg-brand-50" : "border-line"}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium">{a.label}</span>
                    <span className="block truncate text-[11px] text-ink-muted">{a.detail ? `${a.detail} · ${a.email}` : a.email}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-ink-muted">{t(`roles.${a.role}`)}</span>
                </button>
              </li>
            ))}
            {!shown.length && <li className="px-3 py-2 text-[13px] text-ink-muted">{t("login.noMatch")}</li>}
          </ul>
        </div>
      )}
      <p className="mt-2 text-xs text-ink-muted">
        {demoPassword ? (
          <>
            {t("login.demoHint")} <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-ink">{demoPassword}</code>
          </>
        ) : (
          t("login.sharedPassword")
        )}
      </p>

      <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="text-[13px] font-medium">
            {t("login.email")}
          </label>
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="password" className="text-[13px] font-medium">
            {t("login.password")}
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        {error && <Notice tone="critical">{tx(error)}</Notice>}
        <button type="submit" disabled={pending} className="h-10 w-full rounded-lg bg-brand-600 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          {pending ? t("login.preparing") : t("login.submit")}
        </button>
      </form>
    </>
  );
}
