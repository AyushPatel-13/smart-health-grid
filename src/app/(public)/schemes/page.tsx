import type { Metadata } from "next";
import { SchemeFinder, type Need, type SchemeView } from "@/components/public/scheme-finder";
import { Notice, PageHeader } from "@/components/ui/primitives";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "Government health schemes",
  description: "Ayushman card, free delivery, TB support and other free health schemes in Madhya Pradesh.",
};

// Official links only. Amounts were checked in December 2026 and are shown
// with a note to confirm, because schemes change.
const SCHEMES: { key: string; needs: Need[]; link?: string; call?: string }[] = [
  { key: "ayushman", needs: ["card"], link: "https://beneficiary.nha.gov.in/", call: "14555" },
  { key: "vay", needs: ["senior"], link: "https://beneficiary.nha.gov.in/", call: "14555" },
  { key: "free", needs: [] },
  { key: "jssk", needs: ["pregnant", "child"], call: "108" },
  { key: "pmsma", needs: ["pregnant"], link: "https://pmsma.mohfw.gov.in/" },
  { key: "jsy", needs: ["pregnant"] },
  { key: "pmmvy", needs: ["pregnant"], link: "https://pmmvy.wcd.gov.in/" },
  { key: "rbsk", needs: ["child"] },
  { key: "deendayal", needs: ["card"] },
  { key: "nikshay", needs: ["tb"], link: "https://www.nikshay.in/", call: "1800-11-6666" },
  { key: "abha", needs: [], link: "https://abha.abdm.gov.in/" },
];

export default async function SchemesPage() {
  const { t, tx } = await getI18n();
  const schemes: SchemeView[] = SCHEMES.map((s) => ({
    ...s,
    name: tx(`site.schemes.${s.key}.name`),
    what: tx(`site.schemes.${s.key}.what`),
    who: tx(`site.schemes.${s.key}.who`),
    bring: tx(`site.schemes.${s.key}.bring`),
  }));
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title={t("site.schemes.title")} subtitle={t("site.schemes.body")} />
      <Notice tone="info">{t("site.schemes.note")}</Notice>
      <SchemeFinder
        schemes={schemes}
        labels={{
          checkTitle: t("site.schemes.checkTitle"),
          checkHint: t("site.schemes.checkHint"),
          questions: {
            pregnant: t("site.schemes.qPregnant"),
            child: t("site.schemes.qChild"),
            senior: t("site.schemes.qSenior"),
            card: t("site.schemes.qCard"),
            tb: t("site.schemes.qTb"),
          },
          mayApply: t("site.schemes.mayApply"),
          forEveryone: t("site.schemes.forEveryone"),
          showing: t("site.schemes.showing", { n: "{n}" }),
          clear: t("site.schemes.clear"),
          what: t("site.schemes.what"),
          who: t("site.schemes.who"),
          bring: t("site.schemes.bring"),
          official: t("site.schemes.official"),
          call: t("site.schemes.call", { no: "{no}" }),
        }}
      />
    </div>
  );
}
