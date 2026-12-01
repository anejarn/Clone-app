import "server-only";
import type { CoproTicketArea, CoproTicketStatus } from "@/lib/generated/prisma/enums";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { findCopro, syndicAudit, text } from "./common";
import { membership, type CoownerViewer } from "./coowner";
import { dropCoproFile, putCoproFile, type StoredCoproFile } from "./files";

/**
 * Tickets about the parties communes (V2-5): ascenseur, piscine, jardins, éclairage… Reported by a copropriétaire (from
 * the portal, for one of their copropriétés) or by the team; followed by the associés, who assign them to an agent
 * and/or a supplier and move them through OPEN → IN_PROGRESS / WAITING → RESOLVED (or CANCELLED), each change in the
 * ticket's history. Copropriétaires see every ticket of their copropriétés with its history, never who reported it (a
 * copropriétaire's identity is personal data) except their own; an agent sees the tickets assigned to them.
 */

export const TICKET_AREAS = ["ELEVATOR", "POOL", "GARDEN", "LIGHTING", "CLEANING", "PLUMBING", "SECURITY", "OTHER"] as const satisfies readonly CoproTicketArea[];
export const TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "WAITING", "RESOLVED", "CANCELLED"] as const satisfies readonly CoproTicketStatus[];
export const OPEN_TICKET_STATUSES: readonly CoproTicketStatus[] = ["OPEN", "IN_PROGRESS", "WAITING"];
const MAX_PHOTOS = 6;

const ticketNotFound = () => new AppError(404, "NOT_FOUND", "Ticket introuvable.");

export interface TicketInput {
  area: CoproTicketArea;
  title: string;
  description: string;
  buildingId: string | null;
}

function checkInput(input: TicketInput) {
  if (!(TICKET_AREAS as readonly string[]).includes(input.area)) throw new AppError(422, "INVALID_FIELD", "Partie commune invalide.");
  return { title: text(input.title, 3, 160, "Titre : 3 à 160 caractères."), description: text(input.description, 0, 4000, "Description : 4000 caractères au maximum.") };
}

async function create(organizationId: string, coproprieteId: string, reporterId: string, actor: Authorized, input: TicketInput, photos: Uint8Array[]): Promise<{ id: string }> {
  const { title, description } = checkInput(input);
  if (photos.length > MAX_PHOTOS) throw new AppError(422, "TOO_MANY_PHOTOS", `${MAX_PHOTOS} photos au maximum par ticket.`);
  if (input.buildingId && !(await db.coproBuilding.count({ where: { id: input.buildingId, coproprieteId, organizationId } }))) throw new AppError(404, "NOT_FOUND", "Bâtiment introuvable.");
  const stored: StoredCoproFile[] = [];
  try {
    for (const p of photos) stored.push(await putCoproFile(organizationId, coproprieteId, p, true));
    return await db.$transaction(async (tx) => {
      const t = await tx.coproTicket.create({ data: { organizationId, coproprieteId, buildingId: input.buildingId, area: input.area, title, description, reporterId }, select: { id: true } });
      await tx.coproTicketEvent.create({ data: { organizationId, ticketId: t.id, authorId: reporterId, kind: "CREATED", details: { area: input.area } } });
      for (const [i, s] of stored.entries()) await tx.coproFile.create({ data: { organizationId, coproprieteId, kind: "TICKET_PHOTO", title: `${title} (${i + 1})`.slice(0, 160), ...s, ticketId: t.id, uploadedById: reporterId } });
      await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.ticket_created", "copro_ticket", t.id, { area: input.area, photos: stored.length, byCoowner: actor.user.role === "COOWNER" });
      return t;
    });
  } catch (e) {
    for (const s of stored) await dropCoproFile(s.fileKey);
    throw e;
  }
}

/** The team reports a ticket. */
export async function createTicketAsStaff(actor: Authorized, coproprieteId: string, input: TicketInput, photos: Uint8Array[] = []) {
  await findCopro(actor.organizationId, coproprieteId);
  return create(actor.organizationId, coproprieteId, actor.user.id, actor, input, photos);
}

/** A copropriétaire reports a ticket for one of their copropriétés. */
export async function createTicketAsCoowner(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, input: TicketInput, photos: Uint8Array[] = []) {
  await membership(viewer, coproprieteId);
  return create(viewer.organizationId, coproprieteId, viewer.userId, actor, input, photos);
}

export interface TicketUpdate {
  status?: CoproTicketStatus;
  assigneeId?: string | null;
  supplier?: string;
  comment?: string;
}

/** Associés: status, agent, supplier, comment; an assigned agent: status and comment. Each change in the history. */
export async function updateTicket(actor: Authorized, ticketId: string, input: TicketUpdate) {
  const { organizationId } = actor;
  const isAdmin = actor.user.role === "ADMIN";
  await db.$transaction(async (tx) => {
    const t = await tx.coproTicket.findFirst({ where: { id: ticketId, organizationId, ...(!isAdmin && { assigneeId: actor.user.id }) }, select: { id: true, coproprieteId: true, status: true, assigneeId: true, supplier: true } });
    if (!t) throw ticketNotFound();
    const changes: Record<string, unknown> = {};
    if (input.status && input.status !== t.status) {
      if (!(TICKET_STATUSES as readonly string[]).includes(input.status)) throw new AppError(422, "INVALID_FIELD", "Statut invalide.");
      await tx.coproTicket.update({ where: { id: t.id }, data: { status: input.status, resolvedAt: input.status === "RESOLVED" ? new Date() : null } });
      await tx.coproTicketEvent.create({ data: { organizationId, ticketId: t.id, authorId: actor.user.id, kind: "STATUS", details: { from: t.status, to: input.status } } });
      changes.status = input.status;
    }
    if (isAdmin && input.assigneeId !== undefined && input.assigneeId !== t.assigneeId) {
      if (input.assigneeId && !(await tx.user.count({ where: { id: input.assigneeId, organizationId, role: { in: ["ADMIN", "AGENT"] }, deactivatedAt: null } }))) throw new AppError(404, "NOT_FOUND", "Membre de l'équipe introuvable.");
      await tx.coproTicket.update({ where: { id: t.id }, data: { assigneeId: input.assigneeId } });
      await tx.coproTicketEvent.create({ data: { organizationId, ticketId: t.id, authorId: actor.user.id, kind: "ASSIGNED", details: { to: input.assigneeId } } });
      changes.assigneeId = input.assigneeId;
    }
    if (isAdmin && input.supplier !== undefined) {
      const supplier = text(input.supplier, 0, 160, "Prestataire : 160 caractères au maximum.");
      if (supplier !== t.supplier) {
        await tx.coproTicket.update({ where: { id: t.id }, data: { supplier } });
        await tx.coproTicketEvent.create({ data: { organizationId, ticketId: t.id, authorId: actor.user.id, kind: "ASSIGNED", details: { supplier } } });
        changes.supplier = true;
      }
    }
    if (input.comment?.trim()) {
      const body = text(input.comment, 1, 2000, "Commentaire : 2000 caractères au maximum.");
      await tx.coproTicketEvent.create({ data: { organizationId, ticketId: t.id, authorId: actor.user.id, kind: "COMMENT", body } });
      changes.comment = true;
    }
    if (Object.keys(changes).length) await syndicAudit(tx, actor, organizationId, t.coproprieteId, "syndic.ticket_updated", "copro_ticket", t.id, changes as Record<string, string | boolean | null>);
  });
}

/** A copropriétaire comments a ticket of their copropriété. */
export async function commentTicketAsCoowner(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, ticketId: string, comment: string) {
  await membership(viewer, coproprieteId);
  const body = text(comment, 1, 2000, "Commentaire : 2000 caractères au maximum.");
  await db.$transaction(async (tx) => {
    const t = await tx.coproTicket.findFirst({ where: { id: ticketId, coproprieteId, organizationId: viewer.organizationId }, select: { id: true } });
    if (!t) throw ticketNotFound();
    await tx.coproTicketEvent.create({ data: { organizationId: viewer.organizationId, ticketId: t.id, authorId: viewer.userId, kind: "COMMENT", body } });
    await syndicAudit(tx, actor, viewer.organizationId, coproprieteId, "syndic.ticket_updated", "copro_ticket", t.id, { comment: true, byCoowner: true });
  });
}

const TICKET_SELECT = {
  id: true,
  coproprieteId: true,
  area: true,
  title: true,
  description: true,
  status: true,
  supplier: true,
  reporterId: true,
  assigneeId: true,
  createdAt: true,
  resolvedAt: true,
  building: { select: { name: true } },
  copropriete: { select: { name: true } },
  reporter: { select: { name: true, role: true } },
  assignee: { select: { name: true } },
} as const;

/** The team's list: associés every ticket (optionally of one copropriété), agents those assigned to them. */
export async function staffTickets(actor: Authorized, opts: { coproprieteId?: string; open?: boolean } = {}) {
  return db.coproTicket.findMany({
    where: { organizationId: actor.organizationId, ...(opts.coproprieteId && { coproprieteId: opts.coproprieteId }), ...(actor.user.role !== "ADMIN" && { assigneeId: actor.user.id }), ...(opts.open && { status: { in: [...OPEN_TICKET_STATUSES] } }) },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    select: TICKET_SELECT,
    take: 300,
  });
}

/** A ticket with its history and photos, for the team (an agent: only if assigned). */
export async function staffTicket(actor: Authorized, ticketId: string) {
  const t = await db.coproTicket.findFirst({
    where: { id: ticketId, organizationId: actor.organizationId, ...(actor.user.role !== "ADMIN" && { assigneeId: actor.user.id }) },
    select: { ...TICKET_SELECT, events: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, body: true, details: true, authorId: true, createdAt: true } }, files: { select: { id: true, title: true } } },
  });
  if (!t) return null;
  const authors = await db.user.findMany({ where: { id: { in: t.events.map((e) => e.authorId).filter((x): x is string => !!x) } }, select: { id: true, name: true, role: true } });
  return { ...t, events: t.events.map((e) => ({ ...e, author: authors.find((a) => a.id === e.authorId) ?? null })) };
}

/**
 * The tickets of a copropriété for one of its copropriétaires: status, area, history (comments of the team and of
 * copropriétaires), photos — the reporter and the authors shown as « l'équipe » or « un copropriétaire », except the
 * viewer themself (« vous »).
 */
export async function coownerTickets(viewer: CoownerViewer, coproprieteId: string) {
  await membership(viewer, coproprieteId);
  const rows = await db.coproTicket.findMany({
    where: { coproprieteId, organizationId: viewer.organizationId },
    orderBy: [{ createdAt: "desc" }],
    select: { id: true, area: true, title: true, status: true, createdAt: true, resolvedAt: true, reporterId: true, supplier: true, building: { select: { name: true } } },
    take: 200,
  });
  return rows.map(({ reporterId, ...r }) => ({ ...r, mine: reporterId === viewer.userId }));
}

export async function coownerTicket(viewer: CoownerViewer, coproprieteId: string, ticketId: string) {
  await membership(viewer, coproprieteId);
  const t = await db.coproTicket.findFirst({
    where: { id: ticketId, coproprieteId, organizationId: viewer.organizationId },
    select: { id: true, area: true, title: true, description: true, status: true, createdAt: true, resolvedAt: true, reporterId: true, supplier: true, building: { select: { name: true } }, events: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, body: true, details: true, authorId: true, createdAt: true } }, files: { select: { id: true, title: true } } },
  });
  if (!t) return null;
  const authors = await db.user.findMany({ where: { id: { in: t.events.map((e) => e.authorId).filter((x): x is string => !!x) } }, select: { id: true, role: true } });
  const who = (id: string | null): "you" | "team" | "coowner" => (id === viewer.userId ? "you" : authors.find((a) => a.id === id)?.role === "COOWNER" ? "coowner" : "team");
  const { reporterId, events, ...rest } = t;
  return {
    ...rest,
    mine: reporterId === viewer.userId,
    // Only status changes and comments: assignments name the team's members and suppliers' contacts.
    events: events.filter((e) => e.kind !== "ASSIGNED").map(({ authorId, details, ...e }) => ({ ...e, who: who(authorId), to: e.kind === "STATUS" ? ((details as { to?: string } | null)?.to ?? null) : null })),
  };
}
