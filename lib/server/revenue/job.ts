import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { isoNight } from "@/lib/pricing";
import { db } from "../db";
import { refreshSuggestions, runAutoPricing } from "./apply";

/**
 * The worker's daily revenue job (Lot 12, lib/server/jobs/worker.ts « revenue-management »): for every organization
 * with managed homes, the suggestions to validate are recomputed (SUGGEST mode), then the automatic mode runs (AUTO
 * mode: once a day per home, idempotent). One organization failing doesn't stop the others.
 */
export async function runRevenueManagement(now = Date.now(), opts: { organizationId?: string } = {}): Promise<{ organizations: number; suggestions: number; autoHomes: number; autoNights: number; failed: number }> {
  const today = isoNight(todayInTimeZone(MARRAKECH_TIMEZONE, now));
  const orgs = await db.revenueListing.groupBy({ by: ["organizationId"], ...(opts.organizationId && { where: { organizationId: opts.organizationId } }) });
  let suggestions = 0;
  let autoHomes = 0;
  let autoNights = 0;
  let failed = 0;
  for (const { organizationId } of orgs) {
    try {
      suggestions += (await refreshSuggestions(organizationId, today)).suggestions;
      const a = await runAutoPricing(today, { organizationId });
      autoHomes += a.homes;
      autoNights += a.nights;
    } catch (e) {
      failed++;
      console.error(`[revenue-management] ${organizationId}: ${(e as Error).message}`);
    }
  }
  return { organizations: orgs.length, suggestions, autoHomes, autoNights, failed };
}
