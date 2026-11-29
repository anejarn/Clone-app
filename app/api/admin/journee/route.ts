import { requireAdminApi } from "@/lib/server/authz";
import { handle } from "@/lib/server/http";
import { myDaySnapshot } from "@/lib/server/operations/my-day";

/**
 * GET /api/admin/journee → « Ma journée » of the person signed in: their tasks of today and tomorrow (Marrakech) with
 * check-lists and photos, which the phone keeps for offline use (lib/offline/). Only the caller's own tasks, no
 * amounts, no access codes; never cached by the browser or the service worker.
 */
export const GET = handle(async (request: Request) => {
  const access = await requireAdminApi(request, "/admin/ma-journee");
  return Response.json(await myDaySnapshot(access), { headers: { "Cache-Control": "private, no-store" } });
});
