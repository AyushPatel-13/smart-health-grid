import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Help" };

export default async function HelpPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t("site.help.title")} />
      <div className="divide-y divide-line rounded-xl border border-line bg-white">
        {([1, 2, 3, 4, 5, 6] as const).map((n) => (
          <details key={n} className="px-5 py-3.5" open={n === 1}>
            <summary className="text-[15px] font-medium">{t(`site.help.q${n}`)}</summary>
            <p className="mt-2 text-[14px] text-ink-muted">{t(`site.help.a${n}`)}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
