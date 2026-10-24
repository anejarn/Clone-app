import { isoDay } from "@/lib/admin/calendar";
import { resolvePeriod } from "@/lib/dashboard/period";
import { todayInTimeZone } from "@/lib/dates";
import { ID_RE } from "@/lib/ids";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { dashboardIndicators } from "@/lib/server/admin/dashboard";
import { requireAdminApi } from "@/lib/server/authz";
import { handle } from "@/lib/server/http";

/**
 * GET /api/admin/dashboard/indicateurs?periode=mois|mois-precedent|30-jours|annee|personnalisee&du=&au=&bien= → the
 * dashboard's indicators of the caller's organization (Lot 8b). Roles of the Finances section (DASHBOARD_INDICATORS_PATH,
 * associés): agents, owners and guests are refused.
 */
export const GET = handle(async (request: Request) => {
  const { organizationId } = await requireAdminApi(request, "/admin/finances");
  const q = new URL(request.url).searchParams;
  const today = isoDay(todayInTimeZone(MARRAKECH_TIMEZONE));
  const period = resolvePeriod({ periode: q.get("periode") ?? undefined, du: q.get("du") ?? undefined, au: q.get("au") ?? undefined }, today);
  const bien = q.get("bien");
  const r = await dashboardIndicators(organizationId, period, bien && ID_RE.test(bien) ? bien : null);
  return Response.json({ period: r.period, listingId: r.listingId, metrics: r.metrics, reviews: r.reviews }, { headers: { "Cache-Control": "private, no-store" } });
});
