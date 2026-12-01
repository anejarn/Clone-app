import { requireAdminApi } from "@/lib/server/authz";
import { errorResponse, handle, searchParamsObject } from "@/lib/server/http";
import { exportCoproAccounts } from "@/lib/server/syndic/accounts";
import { coproAccountsCsv } from "@/lib/syndic/export";

/**
 * GET /admin/syndic/<id>/export?annee=AAAA[&format=fr|machine] → the copropriété's accounts of that fiscal year as CSV
 * (lib/syndic/export.ts: journal of the calls by lot, owner and key, payments received, supplier invoices by category
 * and key). The copropriété's own accounts only — separate from the organization's export (/api/admin/finances/export).
 * Associés only; another organization's copropriété is a 404; every export audited; never cached.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/admin/syndic/[id]/export">) => {
  const access = await requireAdminApi(request, "/admin/syndic");
  const { id } = await ctx.params;
  const q = searchParamsObject(request);
  const year = Number(q.annee);
  if (!/^\d{4}$/.test(q.annee ?? "") || year < 2000 || year > 2200) return errorResponse(400, "INVALID_INPUT", "annee : AAAA.");
  if (q.format && q.format !== "fr" && q.format !== "machine") return errorResponse(400, "INVALID_INPUT", "format : fr ou machine.");
  const variant = q.format === "machine" ? "machine" : "fr";
  const { rows } = await exportCoproAccounts(access, id, year);
  return new Response(coproAccountsCsv(year, rows, variant), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="copropriete-comptes_${year}${variant === "machine" ? "_machine" : ""}.csv"`,
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
});
