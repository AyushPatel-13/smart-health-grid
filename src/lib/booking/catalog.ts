import type { Queryable } from "../db/types";

// More of the services that Primary and Community Health Centres offer under
// the Indian Public Health Standards (Ayushman Arogya Mandir at PHC level).
// "PHC" services run at every centre; "CHC" ones only at Community Health
// Centres, which have specialists and more equipment. Which services a real
// centre actually runs on a given day is not confirmed here.

export interface CatalogService {
  code: string;
  name: string;
  name_hi: string;
  category: string;
  min: "PHC" | "CHC";
  test: string | null;
  minutes: number;
}

export const EXTRA_SERVICES: CatalogService[] = [
  { code: "SVC-FEVER", name: "Fever & malaria test", name_hi: "बुखार और मलेरिया जाँच", category: "Communicable disease", min: "PHC", test: "DX-MAL", minutes: 6 },
  { code: "SVC-LAB", name: "Blood & urine tests", name_hi: "खून और पेशाब की जाँच", category: "Laboratory", min: "PHC", test: null, minutes: 5 },
  { code: "SVC-PNC", name: "Postnatal check-up (mother & newborn)", name_hi: "प्रसव के बाद जाँच (माँ और नवजात)", category: "Maternal health", min: "PHC", test: null, minutes: 10 },
  { code: "SVC-FP", name: "Family planning counselling", name_hi: "परिवार नियोजन परामर्श", category: "Family planning", min: "PHC", test: null, minutes: 10 },
  { code: "SVC-AYUSH", name: "AYUSH consultation (Ayurveda, Homoeopathy)", name_hi: "आयुष परामर्श (आयुर्वेद, होम्योपैथी)", category: "AYUSH", min: "PHC", test: null, minutes: 10 },
  { code: "SVC-PAED", name: "Child specialist (paediatrics)", name_hi: "बाल रोग विशेषज्ञ", category: "Child health", min: "CHC", test: null, minutes: 12 },
  { code: "SVC-EYE", name: "Eye check-up", name_hi: "आँखों की जाँच", category: "Eye care", min: "CHC", test: null, minutes: 10 },
  { code: "SVC-DENT", name: "Dental check-up", name_hi: "दाँतों की जाँच", category: "Dental", min: "CHC", test: null, minutes: 12 },
  { code: "SVC-MH", name: "Mental health counselling", name_hi: "मानसिक स्वास्थ्य परामर्श", category: "Mental health", min: "CHC", test: null, minutes: 20 },
];

/** Add any missing catalogue services and offer them at every centre of the right type. Never removes anything. */
export async function ensureServiceCatalog(q: Queryable): Promise<number> {
  const [{ n }] = await q.query<{ n: number }>(`select count(*)::int as n from public.services`);
  if (n === 0) return 0; // empty database: the seed creates the core services first
  const added = await q.query<{ id: string }>(
    `insert into public.services (code, name, name_hi, category, min_facility_type, required_test_id, avg_consult_minutes)
     select t.code, t.name, t.name_hi, t.category, t.min, dt.id, t.minutes
       from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::int[])
            as t(code, name, name_hi, category, min, test, minutes)
       left join public.diagnostic_tests dt on dt.code = t.test
     on conflict (code) do nothing
     returning id`,
    [
      EXTRA_SERVICES.map((s) => s.code), EXTRA_SERVICES.map((s) => s.name), EXTRA_SERVICES.map((s) => s.name_hi),
      EXTRA_SERVICES.map((s) => s.category), EXTRA_SERVICES.map((s) => s.min), EXTRA_SERVICES.map((s) => s.test),
      EXTRA_SERVICES.map((s) => s.minutes),
    ],
  );
  if (!added.length) return 0;
  await q.query(
    `insert into public.facility_services (facility_id, service_id)
     select h.id, s.id from public.services s
       join public.health_centres h on s.min_facility_type = 'PHC' or h.facility_type = 'CHC'
      where s.id = any($1::uuid[])
     on conflict (facility_id, service_id) do nothing`,
    [added.map((r) => r.id)],
  );
  return added.length;
}
