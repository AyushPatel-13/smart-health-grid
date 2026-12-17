import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, Phone, Siren } from "lucide-react";
import { dangerCta } from "@/components/public/ui";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/primitives";
import { listServices } from "@/lib/booking/service";
import { withSystem } from "@/lib/db";
import { localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Find the right care" };

// Plain guidance on where to go. General information only: anything urgent
// is sent to 108, and nothing here diagnoses.
const NEEDS = [
  { key: "n1", code: "SVC-OPD" },
  { key: "n2", code: "SVC-ANC" },
  { key: "n3", code: "SVC-IMM" },
  { key: "n4", code: "SVC-NCD" },
  { key: "n5", code: "SVC-TB" },
  { key: "n7", code: "SVC-FEVER" },
  { key: "n8", code: "SVC-LAB" },
  { key: "n9", code: "SVC-PNC" },
  { key: "n10", code: "SVC-FP" },
  { key: "n11", code: "SVC-PAED" },
  { key: "n12", code: "SVC-EYE" },
  { key: "n13", code: "SVC-DENT" },
  { key: "n14", code: "SVC-MH" },
  { key: "n15", code: "SVC-AYUSH" },
  { key: "n6", code: "SVC-SPEC" },
] as const;

const LINES = [
  { no: "108", key: "l108" },
  { no: "112", key: "l112" },
  { no: "102", key: "l102" },
  { no: "14416", key: "l14416" },
] as const;

const ONLINE = [
  { href: "https://esanjeevaniopd.in/", key: "esanjeevani" },
  { href: "https://abha.abdm.gov.in/", key: "abha" },
] as const;

export default async function CarePage() {
  const { t, locale } = await getI18n();
  const services = await withSystem((q) => listServices(q));
  const byCode = new Map(services.map((s) => [s.code, s]));
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("site.care.title")} subtitle={t("site.care.body")} />

      <section className="rounded-xl border-2 border-red-300 bg-red-50 p-5" aria-labelledby="care-emergency">
        <h2 id="care-emergency" className="flex items-center gap-2 text-[16px] font-semibold text-red-900">
          <Siren className="size-5 shrink-0" aria-hidden /> {t("site.care.emergencyTitle")}
        </h2>
        <ul className="mt-3 list-disc space-y-1 pl-6 text-[15px] text-red-950">
          {(["e1", "e2", "e3", "e4", "e5", "e6"] as const).map((k) => (
            <li key={k}>{t(`site.care.${k}`)}</li>
          ))}
        </ul>
        <a href="tel:108" className={`${dangerCta} mt-4`}>
          <Phone className="size-5" aria-hidden /> 108
        </a>
      </section>

      <Card>
        <CardHeader title={t("site.care.whichTitle")} />
        <table className="w-full text-left text-[14px]">
          <thead className="sr-only">
            <tr>
              <th scope="col">{t("site.care.need")}</th>
              <th scope="col">{t("site.care.book")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {NEEDS.map(({ key, code }) => {
              const s = byCode.get(code);
              return (
                <tr key={key}>
                  <td className="px-4 py-3 sm:px-5">{t(`site.care.${key}`)}</td>
                  <td className="px-4 py-3 text-right sm:px-5">
                    {s && (
                      <Link href={`/book?service=${s.id}`} className="font-medium text-brand-700 underline">
                        {localName(s, locale)}
                      </Link>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <div className="grid gap-6 sm:grid-cols-2">
        <Card>
          <CardHeader title={t("site.care.bringTitle")} />
          <CardBody>
            <ul className="list-disc space-y-1.5 pl-5 text-[14px]">
              {(["b1", "b6", "b2", "b3", "b4", "b5"] as const).map((k) => (
                <li key={k}>{t(`site.care.${k}`)}</li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("site.care.linesTitle")} />
          <ul className="divide-y divide-line">
            {LINES.map(({ no, key }) => (
              <li key={no} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <a href={`tel:${no}`} className="tabular w-16 shrink-0 text-[17px] font-semibold text-brand-700 underline">
                  {no}
                </a>
                <span className="text-[13px]">{t(`site.care.${key}`)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card>
        <CardHeader title={t("site.care.onlineTitle")} subtitle={t("site.care.onlineNote")} />
        <ul className="divide-y divide-line">
          {ONLINE.map(({ href, key }) => (
            <li key={key} className="px-4 py-3 sm:px-5">
              <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-brand-700 underline">
                {t(`site.care.${key}`)} <ExternalLink className="size-3.5" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
