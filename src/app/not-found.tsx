import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/user";
import { getI18n } from "@/lib/i18n/server";

export default async function NotFound() {
  const { t } = await getI18n();
  const staff = await getCurrentUser();
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="max-w-md rounded-2xl border border-line bg-white p-8 text-center">
        <p className="font-mono text-sm text-ink-muted">404</p>
        <h1 className="mt-1 text-xl font-semibold">{t("site.notFound.title")}</h1>
        <p className="mt-2 text-[14px] text-ink-muted">{t("site.notFound.body")}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={staff ? "/dashboard" : "/"} className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
            {staff ? t("nav.dashboard") : t("site.nav.home")}
          </Link>
          {!staff && (
            <Link href="/book" className="inline-flex h-10 items-center rounded-lg border border-line px-4 text-sm font-medium hover:bg-slate-50">
              {t("site.nav.book")}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
