import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { primaryCta } from "@/components/public/ui";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/primitives";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "How it works" };

export default async function AboutPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("site.about.title")} subtitle={t("site.about.body")} />
      <div className="grid gap-6 sm:grid-cols-2">
        <Card>
          <CardHeader title={t("site.about.publicTitle")} />
          <CardBody>
            <ol className="list-decimal space-y-2 pl-5 text-[14px]">
              {(["p1", "p2", "p3", "p4"] as const).map((k) => (
                <li key={k}>{t(`site.about.${k}`)}</li>
              ))}
            </ol>
            <Link href="/book" className={`${primaryCta} mt-4`}>
              {t("site.about.tryBook")}
            </Link>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("site.about.staffTitle")} />
          <CardBody>
            <ul className="list-disc space-y-2 pl-5 text-[14px]">
              {(["s1", "s2", "s3", "s4", "s5"] as const).map((k) => (
                <li key={k}>{t(`site.about.${k}`)}</li>
              ))}
            </ul>
            <p className="mt-4 text-[13px] text-ink-muted">{t("site.about.staffDemo")}</p>
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title={t("site.about.safeTitle")} />
        <ul className="divide-y divide-line">
          {(["f1", "f2", "f3", "f4"] as const).map((k) => (
            <li key={k} className="flex items-start gap-2.5 px-4 py-3 text-[14px] sm:px-5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden />
              {t(`site.about.${k}`)}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
