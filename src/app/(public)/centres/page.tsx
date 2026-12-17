import type { Metadata } from "next";
import Link from "next/link";
import { secondaryCta } from "@/components/public/ui";
import { CentresMap } from "@/components/public/centres-map";
import { Badge, PageHeader } from "@/components/ui/primitives";
import { listDistricts } from "@/lib/booking/service";
import { withSystem } from "@/lib/db";
import { localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Health centres" };

export default async function CentresPage({ searchParams }: PageProps<"/centres">) {
  const sp = (await searchParams) as Record<string, string | undefined>;
  const search = (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 60);
  const { t, locale } = await getI18n();
  const { districts, centres, district } = await withSystem(async (q) => {
    const districts = await listDistricts(q);
    const district = districts.find((d) => d.id === sp.district) ?? null;
    const centres = await q.query<{
      id: string; name: string; name_hi: string | null; facility_type: string; block: string | null; address: string | null;
      operational_status: string; is_directory: boolean; services: { name: string; name_hi: string | null }[];
      district: string; latitude: number | null; longitude: number | null;
    }>(
      `select h.id, h.name, h.name_hi, h.facility_type, h.block, h.address, h.operational_status, h.is_directory,
              d.name as district, h.latitude, h.longitude,
              coalesce(json_agg(json_build_object('name', s.name, 'name_hi', s.name_hi) order by s.name) filter (where s.id is not null), '[]'::json) as services
         from public.health_centres h
         join public.districts d on d.id = h.district_id
         left join public.facility_services fs on fs.facility_id = h.id and fs.is_active
         left join public.services s on s.id = fs.service_id
        where case
                when $2::text <> '' then (h.name || ' ' || coalesce(h.block, '') || ' ' || d.name) ilike '%' || $2 || '%'
                                         and ($1::uuid is null or h.district_id = $1::uuid)
                else ($1::uuid is null and not h.is_directory) or h.district_id = $1::uuid
              end
        group by h.id, d.name order by h.facility_type desc, d.name, h.block, h.name
        limit 120`,
      [district?.id ?? null, search.replace(/[\\%_]/g, (c) => "\\" + c)],
    );
    return { districts, centres, district };
  });
  return (
    <>
      <PageHeader title={t("site.centres.title")} subtitle={t("site.centres.body")} />
      <section aria-labelledby="map-title" className="mb-8">
        <h2 id="map-title" className="sr-only">{t("site.map.title")}</h2>
        <CentresMap />
        <p className="mt-2 text-[12px] text-ink-muted">{t("site.map.source")}</p>
      </section>

      <form action="/centres" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] font-medium sm:max-w-xs">
          {t("site.centres.search")}
          <input
            type="search"
            name="q"
            defaultValue={search}
            placeholder={t("site.centres.searchHint")}
            className="h-11 rounded-lg border border-line bg-white px-3 text-[15px] font-normal"
          />
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] font-medium sm:max-w-sm">
          {t("site.book.district")}
          <select name="district" defaultValue={district?.id ?? ""} className="h-11 rounded-lg border border-line bg-white px-3 text-[15px] font-normal">
            <option value="">{search ? t("site.map.allDistricts") : t("site.book.demoDistrict")}</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.is_directory ? `${localName(d, locale)} (${d.centres})` : localName(d, locale)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={secondaryCta}>{t("site.book.show")}</button>
      </form>

      <p className="mb-3 text-[14px] text-ink-muted" aria-live="polite">
        {search ? t("site.centres.found", { n: centres.length, q: search }) : t("site.centres.count", { n: centres.length })}
      </p>
      {!centres.length && <p className="rounded-xl border border-line bg-white p-4 text-[14px]">{t("site.centres.none")}</p>}
      <ul className="grid gap-4 md:grid-cols-2">
        {centres.map((c) => (
          <li key={c.id} className="flex flex-col rounded-xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="text-[16px] font-semibold">{localName(c, locale)}</h3>
              {c.operational_status !== "operational" && (
                <Badge tone="warning">{t(c.operational_status === "limited" ? "site.centres.limited" : "site.centres.closed")}</Badge>
              )}
            </div>
            <p className="text-[13px] text-ink-muted">{t(c.facility_type === "CHC" ? "site.centres.chc" : "site.centres.phc")}</p>
            {c.address && <p className="text-[13px] text-ink-muted">{c.address}</p>}
            {c.is_directory && !c.address?.includes(c.district) && <p className="text-[13px] text-ink-muted">{c.district}</p>}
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
            {c.latitude !== null && (
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${c.latitude},${c.longitude}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 text-[14px] text-ink-muted underline"
              >
                {t("site.map.directions")}
              </a>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
