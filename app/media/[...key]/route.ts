import { STAFF_ROLES } from "@/lib/admin/sections";
import { photoAccess } from "@/lib/server/admin/listings";
import { servicePhotoAccess } from "@/lib/server/concierge/admin";
import { guidePhotoAccess } from "@/lib/server/guide/admin";
import { checkAccess } from "@/lib/server/authz";
import { taskPhotoAccess } from "@/lib/server/operations/tasks";
import { inspectionPhotoAccess } from "@/lib/server/quality/inspections";
import { ticketPhotoAccess } from "@/lib/server/operations/tickets";
import { canSeeTicket } from "@/lib/operations/tickets";
import { errorResponse, handle } from "@/lib/server/http";
import { runAsSystem } from "@/lib/server/rls";
import { fileStorage } from "@/lib/storage";
import { STORAGE_KEY_RE } from "@/lib/storage/types";
import { residentFileAccess } from "@/lib/server/resident/files";

/**
 * GET /media/<key> → an uploaded file of the local store (lib/storage/local.ts). Only keys recorded on a photo are
 * served: a photo of a published listing to anyone (it is on the public site), a draft's photo only to the staff
 * (ADMIN, AGENT with double authentification) of the listing's organization, a field task's photo (tasks/…) only to
 * the staff of the task's organization, a breakdown's photo (tickets/…) only to the staff who can see the ticket
 * (associés of its organization, the agent who reported it or is assigned to it), a welcome guide's photo (guides/…)
 * only to the associés of its organization, a conciergerie service's photo (services/…) only to the staff of its
 * organization (guests get it through their link: /guide/<token>/services/<id>), an inspection's photo (inspections/…,
 * Lot 11: reference or inspector's) and a resident's request photo (residents/…, V2-6; the resident and the partner
 * get theirs through their portals) only to the staff of its organization, never cached. Everything else is
 * 404, so the answer never tells whether a draft, a task or a ticket exists.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/media/[...key]">) => {
  const key = (await ctx.params).key.join("/");
  const missing = () => errorResponse(404, "NOT_FOUND", "Fichier introuvable.");
  if (!STORAGE_KEY_RE.test(key)) return missing();
  // Which record holds the key, and so which organization, is not known before the lookup: it runs on the owner role
  // (documented bypass, docs/DEPLOIEMENT.md) and returns only the organization and whether the file is public. The
  // staff check below then binds the request to the member's organization, which must be the file's.
  const access = await runAsSystem("media key lookup", () => mediaAccess(key));
  if (!access) return missing();
  if (!access.published) {
    const staff = await checkAccess(STAFF_ROLES, { headers: request.headers });
    if (!staff.ok || staff.organizationId !== access.organizationId) return missing();
    if (access.adminOnly && staff.user.role !== "ADMIN") return missing();
    if (access.ticket && !canSeeTicket({ role: staff.user.role, userId: staff.user.id }, access.ticket)) return missing();
  }
  const file = await fileStorage().get(key);
  if (!file) return missing();
  return new Response(file.bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(file.bytes.byteLength),
      // A day for public photos (keys are never reused; a listing taken back to draft drops out within a day);
      // a draft's, a task's or a ticket's photo is never cached by the browser or a CDN.
      "Cache-Control": access.published ? "public, max-age=86400" : "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});

type MediaAccess = { organizationId: string; published: boolean; adminOnly?: boolean; ticket?: { reporterId: string | null; assigneeId: string | null } };

async function mediaAccess(key: string): Promise<MediaAccess | null> {
  let access: MediaAccess | null = null;
  if (key.startsWith("listings/")) access = await photoAccess(key);
  else if (key.startsWith("tasks/")) {
    const task = await taskPhotoAccess(key);
    access = task && { organizationId: task.organizationId, published: false };
  } else if (key.startsWith("tickets/")) {
    const ticket = await ticketPhotoAccess(key);
    access = ticket && { organizationId: ticket.organizationId, published: false, ticket };
  } else if (key.startsWith("guides/")) {
    // Welcome guide photos: the associés here; guests get them through their link (/guide/<token>/photos/<id>).
    const guide = await guidePhotoAccess(key);
    access = guide && { organizationId: guide.organizationId, published: false, adminOnly: true };
  } else if (key.startsWith("inspections/")) {
    // Lot 11: reference photos of the rooms and the inspectors' photos, to the organization's staff.
    const inspection = await inspectionPhotoAccess(key);
    access = inspection && { organizationId: inspection.organizationId, published: false };
  } else if (key.startsWith("residents/")) {
    // V2-6: photos of residents' requests (the resident's, the partner's), to the organization's staff.
    const file = await residentFileAccess(key);
    access = file && { organizationId: file.organizationId, published: false };
  } else if (key.startsWith("services/")) {
    const service = await servicePhotoAccess(key);
    access = service && { organizationId: service.organizationId, published: false };
  }
  return access;
}
