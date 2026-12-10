import type { Metadata } from "next";
import { Notice, PageHeader } from "@/components/ui/primitives";
import { isDemoMode } from "@/lib/env";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Privacy notice" };

export default async function PrivacyPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t("site.privacy.title")} />
      {isDemoMode() && <Notice tone="warning" className="mb-4">{t("site.demoStorage")}</Notice>}
      <div className="space-y-5 rounded-xl border border-line bg-white p-5">
        {(["collect", "use", "share", "advice"] as const).map((k) => (
          <section key={k}>
            <h2 className="text-[16px] font-semibold">{t(`site.privacy.${k}Title`)}</h2>
            <p className="mt-1 text-[15px] text-ink-muted">{t(`site.privacy.${k}`)}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
