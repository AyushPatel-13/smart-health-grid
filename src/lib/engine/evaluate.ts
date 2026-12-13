import type { Queryable } from "../db/types";
import { loadSnapshots } from "../data/snapshot";
import { obligationAlerts, refreshRecommendations } from "../distribution/service";
import { workforceAlerts } from "../workforce/service";
import { overloadAlerts } from "../operations/live";
import { syncAlerts } from "./alerts";

/**
 * One deterministic evaluation pass over all facilities (trusted context):
 * rule alerts (stock, beds, staffing, diagnostics, footfall, freshness,
 * obligations, workforce) and persisted distribution recommendations.
 */
export async function evaluateAll(q: Queryable, today: string, facilityIds?: string[] | null) {
  // A change at one centre can alter lending within its district, so the whole
  // district is re-evaluated; with no centres given, every district is.
  let scope: string[] | null = null;
  if (facilityIds?.length) {
    const rows = await q.query<{ id: string }>(
      `select h.id from public.health_centres h
        where h.district_id in (select district_id from public.health_centres where id = any($1::uuid[]))`,
      [facilityIds],
    );
    scope = rows.map((r) => r.id);
    if (!scope.length) return { created: 0, updated: 0, resolved: 0, recommendations: { created: 0, total: 0, superseded: 0 } };
  }
  const snaps = await loadSnapshots(q, { today, facilityIds: scope });
  const ids = snaps.map((s) => s.facility.id);
  const extra = [...(await obligationAlerts(q, ids, today)), ...(await workforceAlerts(q, snaps, today)), ...(await overloadAlerts(q, snaps, today))];
  const alerts = await syncAlerts(q, snaps, today, extra);
  const recommendations = await refreshRecommendations(q, snaps, today);
  return { ...alerts, recommendations };
}
