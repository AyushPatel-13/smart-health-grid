import type { Metadata } from "next";
import Link from "next/link";
import { Badge, PageHeader } from "@/components/ui/primitives";
import { withSystem } from "@/lib/db";
import { localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Health centres" };

export default async function CentresPage() {
  const { t, locale } = await getI18n();
  const centres = await withSystem((q) =>
    q.query<{
      id: string; name: string; name_hi: string | null; facility_type: string; address: string | null; operational_status: string;
      services: { name: string; name_hi: string | null }[];
    }>(
      `select h.id, h.name, h.name_hi, h.facility_type, h.address, h.operational_status,
              coalesce(json_agg(json_build_object('name', s.name, 'name_hi', s.name_hi) order by s.name) filter (where s.id is not null), '[]'::json) as services
         from public.health_centres h
         left join public.facility_services fs on fs.facility_id = h.id and fs.is_active
         left join public.services s on s.id = fs.service_id
        group by h.id order by h.name`,
    ),
  );
  return (
    <>
      <PageHeader title={t("site.centres.title")} subtitle={t("site.centres.body")} />
      <ul className="grid gap-4 md:grid-cols-2">
        {centres.map((c) => (
          <li key={c.id} className="flex flex-col rounded-xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="text-[16px] font-semibold">{localName(c, locale)}</h2>
              {c.operational_status !== "operational" && (
                <Badge tone="warning">{t(c.operational_status === "limited" ? "site.centres.limited" : "site.centres.closed")}</Badge>
              )}
            </div>
            <p className="text-[13px] text-ink-muted">{t(c.facility_type === "CHC" ? "site.centres.chc" : "site.centres.phc")}</p>
            {c.address && <p className="text-[13px] text-ink-muted">{c.address}</p>}
            <p className="mt-3 flex-1 text-[14px]">
              <span className="font-medium">{t("site.centres.services")}: </span>
              {c.services.map((s) => localName(s, locale)).join(", ")}
            </p>
            {c.operational_status !== "non_operational" && (
              <Link
                href={`/book?centre=${c.id}`}
                prefetch={false}
                className="mt-3 font-medium text-brand-700 underline"
                aria-label={`${t("site.centres.book")}: ${localName(c, locale)}`}
              >
                {t("site.centres.book")}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
