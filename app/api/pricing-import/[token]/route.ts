import { isoNight } from "@/lib/pricing";
import { staffToday } from "@/lib/server/admin/bookings";
import { handle, readJson } from "@/lib/server/http";
import { importExternalPrices, importSchema, ImportRefused, toolOrganization } from "@/lib/server/revenue/tool";

/**
 * POST /api/pricing-import/<token>: the organization's external dynamic-pricing tool sends nightly prices (V2-4).
 * No session: the 256-bit token (Revenus → Outil de prix externe) is the key, looked up by its SHA-256; unknown or
 * revoked → 404; 20 bad tokens per client address in 10 minutes and 60 imports per organization in 10 minutes → 429.
 * Body (JSON, 512 KB at most): { reason?, prices: [{ listingId, night: "yyyy-MM-dd", priceCents, minNights? }] }, at
 * most 2 000 lines. All or nothing: a refused line (home not handed to the tool or of another organization, past or
 * too far night, price outside the home's floor / ceiling, minimum stay below the home's) → 422 with every error and
 * nothing written. Otherwise 200 { batchId, nights, changed }: written as the nights' revenue prices, journaled
 * (origin IMPORT, undo from the journal), reported to the platforms. Never cached, never indexed.
 */

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export const POST = handle(async (request: Request, ctx: RouteContext<"/api/pricing-import/[token]">) => {
  const organizationId = await toolOrganization(request, (await ctx.params).token);
  if (organizationId instanceof Response) return organizationId;
  const body = await readJson(request, importSchema, { maxBytes: 512 * 1024 });
  try {
    const r = await importExternalPrices(organizationId, body, isoNight(staffToday()));
    return Response.json(r, { status: 200, headers });
  } catch (e) {
    if (e instanceof ImportRefused) return Response.json({ error: { code: e.code, message: e.message, lines: e.errors } }, { status: 422, headers });
    throw e;
  }
});
