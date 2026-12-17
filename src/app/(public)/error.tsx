"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";

export default function PublicError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="mx-auto mt-6 max-w-md rounded-2xl border border-line bg-white p-8 text-center">
      <AlertTriangle className="mx-auto size-8 text-amber-600" aria-hidden />
      <h1 className="mt-3 text-xl font-semibold">{t("site.oops.title")}</h1>
      <p className="mt-2 text-[14px] text-ink-muted">{t("site.oops.body")}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={reset} className="h-10 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
          {t("common.retry")}
        </button>
        <Link href="/" className="inline-flex h-10 items-center rounded-lg border border-line px-4 text-sm font-medium hover:bg-slate-50">
          {t("site.nav.home")}
        </Link>
      </div>
    </div>
  );
}
