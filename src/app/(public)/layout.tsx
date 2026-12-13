import Link from "next/link";
import { HeartPulse, Phone } from "lucide-react";
import { signOutAction } from "@/app/actions/booking";
import { LanguageSwitch } from "@/components/layout/app-shell";
import { ConnectivityBar, ServiceWorkerRegistrar } from "@/components/offline/connectivity";
import { NavLink } from "@/components/public/nav-link";
import { getCurrentPatient } from "@/lib/booking/current";
import { getI18n } from "@/lib/i18n/server";

export default async function PublicLayout({ children }: LayoutProps<"/">) {
  const { t } = await getI18n();
  const patient = await getCurrentPatient();
  const footerLink = "hover:text-white hover:underline";
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:bg-white focus:px-4 focus:py-2">
        {t("app.skipToContent")}
      </a>
      <div className="no-print bg-amber-100 px-4 py-1.5 text-center text-[12px] font-medium text-amber-900" role="note">
        {t("site.notice")}
      </div>
      <div className="no-print bg-navy-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-1.5 text-[13px]">
          <a href="tel:108" className="flex items-center gap-1.5 font-medium hover:underline">
            <Phone className="size-3.5" aria-hidden />
            {t("site.emergencyBar")}
          </a>
          <LanguageSwitch />
        </div>
      </div>
      <header className="no-print border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3">
          <Link href="/" prefetch={false} className="flex items-center gap-2.5 pb-1">
            <span className="grid size-10 place-items-center rounded-xl bg-teal-600 text-white">
              <HeartPulse className="size-6" aria-hidden />
            </span>
            <span className="text-lg font-semibold tracking-tight">{t("app.name")}</span>
          </Link>
          <div className="flex items-center gap-2 pb-1 text-[14px] font-medium">
            {patient ? (
              <form action={signOutAction}>
                <button type="submit" className="min-h-10 rounded-lg px-3 text-ink-muted hover:bg-slate-100 hover:text-ink">
                  {t("site.account.signOut")}
                </button>
              </form>
            ) : (
              <>
                <Link href="/signin" prefetch={false} className="inline-flex min-h-10 items-center rounded-lg px-3 hover:bg-slate-100">
                  {t("site.nav.signIn")}
                </Link>
                <Link href="/signup" prefetch={false} className="inline-flex min-h-10 items-center rounded-lg bg-brand-600 px-3.5 text-white hover:bg-brand-700">
                  {t("site.nav.signUp")}
                </Link>
              </>
            )}
          </div>
          <nav aria-label={t("site.nav.label")} className="-mx-4 flex w-[calc(100%+2rem)] overflow-x-auto px-1 [scrollbar-width:none]">
            <NavLink href="/">{t("site.nav.home")}</NavLink>
            <NavLink href="/book">{t("site.nav.book")}</NavLink>
            {patient && <NavLink href="/patient">{t("site.nav.mine")}</NavLink>}
            <NavLink href="/centres">{t("site.nav.centres")}</NavLink>
            <NavLink href="/care">{t("site.nav.care")}</NavLink>
            <NavLink href="/help">{t("site.nav.help")}</NavLink>
          </nav>
        </div>
      </header>
      <ServiceWorkerRegistrar />
      <ConnectivityBar />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
        {children}
      </main>
      <footer className="no-print bg-navy-900 text-slate-300">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-[14px] sm:grid-cols-[2fr_1fr_1fr]">
          <div>
            <p className="font-semibold text-white">{t("app.name")}</p>
            <p className="mt-1 max-w-sm">{t("site.footer.about")}</p>
          </div>
          <ul className="space-y-1.5">
            <li className="font-semibold text-white">{t("site.footer.visit")}</li>
            <li><Link prefetch={false} href="/book" className={footerLink}>{t("site.nav.book")}</Link></li>
            <li><Link prefetch={false} href="/patient" className={footerLink}>{t("site.nav.mine")}</Link></li>
            <li><Link prefetch={false} href="/centres" className={footerLink}>{t("site.nav.centres")}</Link></li>
          </ul>
          <ul className="space-y-1.5">
            <li className="font-semibold text-white">{t("site.footer.info")}</li>
            <li><Link prefetch={false} href="/care" className={footerLink}>{t("site.care.title")}</Link></li>
            <li><Link prefetch={false} href="/about" className={footerLink}>{t("site.nav.about")}</Link></li>
            <li><Link prefetch={false} href="/help" className={footerLink}>{t("site.help.title")}</Link></li>
            <li><Link prefetch={false} href="/privacy" className={footerLink}>{t("site.privacy.title")}</Link></li>
            <li><Link prefetch={false} href="/login" className={footerLink}>{t("patient.staffLogin")}</Link></li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
