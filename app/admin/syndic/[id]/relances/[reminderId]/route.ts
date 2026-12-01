import { requireAdminApi } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { reminderLetter } from "@/lib/server/syndic/accounts";
import { renderReminderPdf } from "@/lib/syndic/pdf";

/** GET /admin/syndic/<id>/relances/<reminderId> → the reminder letter (PDF) of a copropriétaire (V2-5), in the copropriétaire's language; associés only. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/admin/syndic/[id]/relances/[reminderId]">) => {
  const access = await requireAdminApi(request, "/admin/syndic");
  const { id, reminderId } = await ctx.params;
  const d = await reminderLetter(access.organizationId, id, reminderId);
  if (!d) return errorResponse(404, "NOT_FOUND", "Relance introuvable.");
  const org = await db.organization.findUniqueOrThrow({ where: { id: access.organizationId }, select: { name: true, legalName: true, legalAddress: true, ice: true } });
  const pdf = await renderReminderPdf({ organization: org, copropriete: d.reminder.copropriete, owner: { name: d.reminder.owner.name }, level: d.reminder.level, sentAt: d.reminder.sentAt, amountDueCents: d.reminder.amountDueCents, lines: d.lines }, new Date(), d.locale);
  return privateFileResponse(pdf, "application/pdf", `relance-${d.reminder.level}.pdf`, true);
});
