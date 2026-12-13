import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HeartPulse } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/user";
import { withSystem } from "@/lib/db";
import { getDataMode, isDemoMode } from "@/lib/env";
import { localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";
import { DEMO_PASSWORD } from "@/lib/db/seed";
import { STAFF_EMAIL_DOMAIN } from "@/lib/db/staff-accounts";
import type { Role } from "@/lib/auth/permissions";
import { LoginForm, type LoginAccount } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const STATE = "state";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { t, locale } = await getI18n();
  const demo = isDemoMode();
  const picked = (await searchParams).district;
  const district = typeof picked === "string" && /^([0-9a-f-]{36}|state)$/i.test(picked) ? picked : "";

  const { districts, accounts } = await withSystem(async (q) => {
    const districts = await q.query<{ id: string; name: string; name_hi: string | null; is_directory: boolean }>(
      `select id, name, name_hi, is_directory from public.districts order by is_directory, name`,
    );
    if (!district) return { districts, accounts: [] as LoginAccount[] };
    const rows = await q.query<{ email: string; full_name: string; role: Role; centre: string | null; centre_hi: string | null; type: string | null; block: string | null }>(
      `select p.email, p.full_name, p.role, h.name as centre, h.name_hi as centre_hi, h.facility_type as type, h.block
         from public.profiles p
         left join public.health_centres h on h.id = p.facility_id
        where p.is_active and p.email like $2
          and (case when $1 = '${STATE}' then p.district_id is null and p.facility_id is null
                    else coalesce(h.district_id, p.district_id) = $1::uuid end)
        order by p.role <> 'district_admin', h.facility_type nulls first, h.name, p.email`,
      [district, `%@${STAFF_EMAIL_DOMAIN}`],
    );
    return {
      districts,
      accounts: rows.map((r) => ({
        email: r.email,
        role: r.role,
        label: r.centre ? localName({ name: r.centre, name_hi: r.centre_hi }, locale) : r.full_name,
        detail: r.centre ? [r.type, r.block].filter(Boolean).join(" · ") : null,
      })),
    };
  });

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {demo && (
        <div className="bg-amber-100 px-4 py-1.5 text-center text-[12px] font-medium text-amber-900" role="region" aria-label={t("demo.badge")}>
          {t("demo.banner")}
        </div>
      )}
      <main id="main" className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="grid w-full max-w-5xl gap-6 md:grid-cols-[1fr_1.15fr]">
          <div className="hidden flex-col justify-between rounded-2xl bg-navy-900 p-8 text-white md:flex">
            <div>
              <span className="grid size-10 place-items-center rounded-xl bg-teal-600">
                <HeartPulse className="size-6" aria-hidden />
              </span>
              <p className="mt-6 text-2xl font-semibold">{t("app.name")}</p>
              <p className="mt-2 text-sm text-slate-300">{t("app.tagline")}</p>
              <p className="mt-6 text-sm text-slate-300">{t("login.districtWise")}</p>
            </div>
            <ul className="mt-8 space-y-2 text-sm text-slate-300">
              <li>• {t("nav.inventory")} · {t("nav.footfall")} · {t("nav.beds")}</li>
              <li>• {t("nav.attendance")} · {t("nav.diagnostics")}</li>
              <li>• {t("nav.forecasts")} · {t("nav.risk")} · {t("nav.redistribution")}</li>
            </ul>
            <p className="mt-6 text-xs text-slate-400">{t("login.simulatedNote")}</p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
            <div className="mb-6 flex items-center gap-2 md:hidden">
              <HeartPulse className="size-6 text-teal-600" aria-hidden />
              <span className="font-semibold">{t("app.name")}</span>
            </div>
            <h1 className="text-xl font-semibold">{t("login.title")}</h1>
            <p className="mt-1 text-sm text-ink-muted">{getDataMode() === "supabase" ? t("login.supabaseHint") : t("login.subtitle")}</p>
            <LoginForm
              districts={[
                ...districts.map((d) => ({ id: d.id, name: localName(d, locale), real: d.is_directory })),
                { id: STATE, name: t("login.stateLevel"), real: false },
              ]}
              district={district}
              accounts={accounts}
              demoPassword={demo ? DEMO_PASSWORD : null}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
