import "server-only";
import { isoDay } from "@/lib/admin/calendar";
import { todayInTimeZone } from "@/lib/dates";
import type { MandateStatus, MandateType } from "@/lib/generated/prisma/enums";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { notifier } from "@/lib/notifications";
import { introProblem, MANDATE_TYPE_LABEL, mandateTerms, MANDATE_TYPES, terminationPlan, type IntroProblem, type MandateIntro } from "@/lib/quality/mandate";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Management mandates (Lot 11). An associé creates or changes a home's mandate (type, commission — default from the
 * organization's parameters —, « annonces et encaissements au nom du propriétaire »); saving copies the terms onto the
 * home (Listing.commissionBps and, for « gestion à distance », the owner as the cleaning fees' beneficiary), which the
 * financial split reads for the bookings computed from then on (« Réappliquer les conditions du bien » for earlier
 * ones). A mandate may carry an « offre de lancement »: an introductory commission up to a date included, then the
 * normal one — typed per mandate, applied by the split by date (lib/finance/split.ts); like the commission, it is
 * taken by the splits computed from then on (months already closed and statements already issued never change).
 * The owner terminates it from the portal, without fees: confirmation required, effective after the notice
 * (noticeDays), audited, the associés told; with « au nom du propriétaire » the owner keeps the platforms' listing and
 * its reviews (recorded: ownerKeepsListing). The worker makes due terminations effective (home back to draft: off the
 * site). Associés see every mandate of their organization; an owner only theirs; anything else is « introuvable ».
 */

export interface MandateView {
  id: string;
  listingId: string;
  listingTitle: string;
  ownerId: string;
  ownerName: string;
  type: MandateType;
  typeLabel: string;
  commissionBps: number;
  /** « Offre de lancement »: the introductory commission and its last day (included); null = none. */
  intro: MandateIntro | null;
  ownerNameListing: boolean;
  noticeDays: number;
  startsOn: string;
  status: MandateStatus;
  terminationRequestedAt: string | null;
  terminationEffectiveOn: string | null;
  ownerKeepsListing: boolean | null;
}

const SELECT = {
  id: true,
  listingId: true,
  ownerId: true,
  type: true,
  ownerNameListing: true,
  noticeDays: true,
  startsOn: true,
  status: true,
  terminationRequestedAt: true,
  terminationEffectiveOn: true,
  ownerKeepsListing: true,
  introCommissionBps: true,
  introEndsOn: true,
  listing: { select: { title: true, commissionBps: true } },
  owner: { select: { name: true } },
} as const;

type Row = { id: string; listingId: string; ownerId: string; type: MandateType; ownerNameListing: boolean; noticeDays: number; startsOn: Date; status: MandateStatus; terminationRequestedAt: Date | null; terminationEffectiveOn: Date | null; ownerKeepsListing: boolean | null; introCommissionBps: number | null; introEndsOn: Date | null; listing: { title: string; commissionBps: number }; owner: { name: string } };

const view = (m: Row): MandateView => ({
  id: m.id,
  listingId: m.listingId,
  listingTitle: m.listing.title,
  ownerId: m.ownerId,
  ownerName: m.owner.name,
  type: m.type,
  typeLabel: MANDATE_TYPE_LABEL[m.type],
  commissionBps: m.listing.commissionBps,
  intro: m.introCommissionBps !== null && m.introEndsOn ? { commissionBps: m.introCommissionBps, endsOn: isoDay(m.introEndsOn) } : null,
  ownerNameListing: m.ownerNameListing,
  noticeDays: m.noticeDays,
  startsOn: isoDay(m.startsOn),
  status: m.status,
  terminationRequestedAt: m.terminationRequestedAt?.toISOString() ?? null,
  terminationEffectiveOn: m.terminationEffectiveOn ? isoDay(m.terminationEffectiveOn) : null,
  ownerKeepsListing: m.ownerKeepsListing,
});

export async function listMandates(organizationId: string, opts: { ownerId?: string; listingId?: string; open?: boolean } = {}): Promise<MandateView[]> {
  const rows = await db.managementMandate.findMany({
    where: { organizationId, ...(opts.ownerId && { ownerId: opts.ownerId }), ...(opts.listingId && { listingId: opts.listingId }), ...(opts.open && { status: { not: "TERMINATED" } }) },
    select: SELECT,
    orderBy: [{ status: "asc" }, { startsOn: "desc" }, { id: "asc" }],
  });
  return rows.map(view);
}

/** The home's mandate not terminated, if any. */
export async function openMandate(organizationId: string, listingId: string): Promise<MandateView | null> {
  const m = await db.managementMandate.findFirst({ where: { organizationId, listingId, status: { not: "TERMINATED" } }, select: SELECT });
  return m ? view(m) : null;
}

export interface MandateInput {
  type: MandateType;
  /** Basis points typed by the associé; null = the type's default (organization parameter). */
  commissionBps: number | null;
  ownerNameListing: boolean;
  /** yyyy-MM-dd; null = today. */
  startsOn: string | null;
  /** « Offre de lancement »: rate (basis points) and last day (yyyy-MM-dd, included); null = none; absent = unchanged. */
  intro?: { commissionBps: number | null; endsOn: string | null } | null;
}

/** The refusal of an offer that can't be saved (lib/quality/mandate.ts introProblem). */
function introError(problem: IntroProblem): AppError {
  switch (problem) {
    case "INCOMPLETE":
      return new AppError(422, "INVALID_INTRO_INCOMPLETE", "Offre de lancement : saisissez le taux et le dernier jour ensemble.");
    case "RATE":
      return new AppError(422, "INVALID_INTRO_RATE", "Taux de lancement entre 0 et 100 %.");
    case "ABOVE_NORMAL":
      return new AppError(422, "INVALID_INTRO_ABOVE_NORMAL", "Le taux de lancement ne peut pas dépasser la commission du mandat.");
    case "DATE":
      return new AppError(422, "INVALID_INTRO_DATE", "Dernier jour de l'offre de lancement invalide.");
    case "BEFORE_START":
      return new AppError(422, "INVALID_INTRO_BEFORE_START", "L'offre de lancement ne peut pas finir avant le début du mandat.");
  }
}

/** Creates the home's mandate, or changes its open one; writes the terms on the home. Associés. */
export async function saveMandate(actor: Authorized, listingId: string, input: MandateInput): Promise<{ id: string }> {
  const { organizationId } = actor;
  if (!MANDATE_TYPES.includes(input.type)) throw new AppError(422, "INVALID_TYPE", "Type de mandat invalide.");
  if (input.commissionBps !== null && (!Number.isInteger(input.commissionBps) || input.commissionBps < 0 || input.commissionBps > 10_000)) throw new AppError(422, "INVALID_COMMISSION", "Commission entre 0 et 100 %.");
  if (input.startsOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn)) throw new AppError(422, "INVALID_DATE", "Date de début invalide.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sigma.mandate'), hashtext(${listingId}))`;
    const listing = await tx.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { id: true, ownerId: true, managementType: true, commissionBps: true, cleaningFeeBeneficiary: true } });
    if (!listing) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    if (listing.managementType === "SUBLEASE") throw new AppError(409, "SUBLEASE", "Un bien en sous-location n'a pas de mandat de gestion (Sigma verse un loyer).");
    const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { defaultCommissionBps: true, remoteCommissionBps: true, mandateNoticeDays: true } });
    const terms = mandateTerms(input.type, org, input.commissionBps);
    const current = await tx.managementMandate.findFirst({ where: { organizationId, listingId, status: { not: "TERMINATED" } }, select: { id: true, type: true, ownerNameListing: true, status: true, ownerId: true, startsOn: true, introCommissionBps: true, introEndsOn: true } });
    if (current?.status === "TERMINATION_REQUESTED") throw new AppError(409, "TERMINATION_REQUESTED", "Le propriétaire a résilié ce mandat : annulez la résiliation avant de le modifier.");
    const startsOn = input.startsOn ?? (current ? isoDay(current.startsOn) : isoDay(todayInTimeZone(MARRAKECH_TIMEZONE)));
    // The offer after this save: what was typed, or (absent) the mandate's own, checked against the terms saved now.
    const before: MandateIntro | null = current && current.introCommissionBps !== null && current.introEndsOn ? { commissionBps: current.introCommissionBps, endsOn: isoDay(current.introEndsOn) } : null;
    const typed = input.intro === undefined ? before : input.intro;
    let intro: MandateIntro | null = null;
    if (typed && (typed.commissionBps !== null || typed.endsOn)) {
      const problem = introProblem(typed, terms.commissionBps, startsOn);
      if (problem) throw introError(problem);
      intro = { commissionBps: typed.commissionBps!, endsOn: typed.endsOn! };
    }
    const introData = { introCommissionBps: intro?.commissionBps ?? null, introEndsOn: intro ? new Date(`${intro.endsOn}T00:00:00Z`) : null };
    await tx.listing.update({ where: { id: listing.id }, data: { commissionBps: terms.commissionBps, cleaningFeeBeneficiary: terms.cleaningFeeBeneficiary } });
    const details = { listingId, type: input.type, commissionBps: { from: listing.commissionBps, to: terms.commissionBps }, cleaningFeeBeneficiary: { from: listing.cleaningFeeBeneficiary, to: terms.cleaningFeeBeneficiary }, ownerNameListing: input.ownerNameListing, intro: { from: before && { ...before }, to: intro && { ...intro } } };
    if (current) {
      await tx.managementMandate.update({ where: { id: current.id }, data: { type: input.type, ownerNameListing: input.ownerNameListing, ...introData, ...(input.startsOn && { startsOn: new Date(`${input.startsOn}T00:00:00Z`) }) } });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "mandate.updated", targetType: "mandate", targetId: current.id, details });
      return { id: current.id };
    }
    const m = await tx.managementMandate.create({
      data: { organizationId, listingId, ownerId: listing.ownerId, type: input.type, ownerNameListing: input.ownerNameListing, noticeDays: org.mandateNoticeDays, startsOn: new Date(`${startsOn}T00:00:00Z`), ...introData, createdById: actor.user.id },
      select: { id: true },
    });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "mandate.created", targetType: "mandate", targetId: m.id, details: { ...details, noticeDays: org.mandateNoticeDays, startsOn } });
    return m;
  });
}

async function associates(organizationId: string) {
  return db.user.findMany({ where: { organizationId, role: "ADMIN", deactivatedAt: null }, select: { name: true, email: true, phone: true } });
}

/**
 * The owner gives notice from the portal (no fee). `confirm` must be the word the page asks for (« RÉSILIER »): a
 * single click never ends a mandate. Returns the effective date.
 */
export async function requestTermination(actor: Authorized, mandateId: string, input: { confirm: string; reason: string }, today = isoDay(todayInTimeZone(MARRAKECH_TIMEZONE))): Promise<{ effectiveOn: string; ownerKeepsListing: boolean }> {
  const { organizationId } = actor;
  if (actor.user.role !== "OWNER") throw new AppError(403, "FORBIDDEN", "Accès refusé.");
  if (input.confirm.trim().toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "") !== "RESILIER") throw new AppError(422, "CONFIRMATION_REQUIRED", "Pour confirmer, tapez RÉSILIER.");
  const reason = input.reason.trim().slice(0, 1000);
  const r = await db.$transaction(async (tx) => {
    const m = await tx.managementMandate.findFirst({ where: { id: mandateId, organizationId, ownerId: actor.user.id }, select: { id: true, status: true, noticeDays: true, ownerNameListing: true, listingId: true, listing: { select: { title: true } } } });
    if (!m) throw new AppError(404, "NOT_FOUND", "Mandat introuvable.");
    if (m.status !== "ACTIVE") throw new AppError(409, "ALREADY_TERMINATED", "Ce mandat est déjà résilié.");
    const plan = terminationPlan(today, m.noticeDays, m.ownerNameListing);
    await tx.managementMandate.update({
      where: { id: m.id },
      data: { status: "TERMINATION_REQUESTED", terminationRequestedAt: new Date(), terminationRequestedById: actor.user.id, terminationEffectiveOn: new Date(`${plan.effectiveOn}T00:00:00Z`), terminationReason: reason || null, ownerKeepsListing: plan.ownerKeepsListing },
    });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "mandate.termination_requested", targetType: "mandate", targetId: m.id, details: { listingId: m.listingId, effectiveOn: plan.effectiveOn, noticeDays: m.noticeDays, feesCents: 0, ownerKeepsListing: plan.ownerKeepsListing, reasonLength: reason.length } });
    return { ...plan, title: m.listing.title };
  });
  const text = `${actor.user.name} a résilié le mandat de gestion de « ${r.title} » depuis son espace propriétaire, sans frais. Fin du mandat le ${r.effectiveOn.split("-").reverse().join("/")}.${r.ownerKeepsListing ? " Annonces au nom du propriétaire : il garde son annonce et ses avis sur les plateformes." : " Les annonces sont au nom de Sigma : à retirer des plateformes à la fin du mandat."}\n\nOuvrez Qualité → Mandats dans l'espace équipe.`;
  for (const u of await associates(organizationId)) {
    try {
      await notifier().send({ kind: "mandate_termination", to: u, subject: `Sigma : résiliation du mandat de ${r.title}`, text, channels: ["email", "whatsapp"] });
    } catch (e) {
      console.error(`termination notification failed: ${(e as Error).message}`);
    }
  }
  return { effectiveOn: r.effectiveOn, ownerKeepsListing: r.ownerKeepsListing };
}

/** An associé takes a termination back at the owner's request (audited). */
export async function cancelTermination(actor: Authorized, mandateId: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const m = await tx.managementMandate.findFirst({ where: { id: mandateId, organizationId }, select: { id: true, status: true } });
    if (!m) throw new AppError(404, "NOT_FOUND", "Mandat introuvable.");
    if (m.status !== "TERMINATION_REQUESTED") throw new AppError(409, "NOT_REQUESTED", "Aucune résiliation en cours sur ce mandat.");
    await tx.managementMandate.update({ where: { id: m.id }, data: { status: "ACTIVE", terminationRequestedAt: null, terminationRequestedById: null, terminationEffectiveOn: null, terminationReason: null, ownerKeepsListing: null } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "mandate.termination_cancelled", targetType: "mandate", targetId: m.id });
  });
}

/** Worker (daily): terminations whose date has come; the home goes back to draft (off the site). */
export async function finalizeTerminations(today = todayInTimeZone(MARRAKECH_TIMEZONE)): Promise<{ terminated: number }> {
  const due = await db.managementMandate.findMany({ where: { status: "TERMINATION_REQUESTED", terminationEffectiveOn: { lte: today } }, select: { id: true, organizationId: true, listingId: true, ownerKeepsListing: true } });
  for (const m of due) {
    await db.$transaction(async (tx) => {
      await tx.managementMandate.update({ where: { id: m.id }, data: { status: "TERMINATED", terminatedAt: new Date() } });
      await tx.listing.update({ where: { id: m.listingId }, data: { status: "DRAFT" } });
      await recordAudit(tx, { organizationId: m.organizationId, actorId: null, action: "mandate.terminated", targetType: "mandate", targetId: m.id, details: { listingId: m.listingId, ownerKeepsListing: m.ownerKeepsListing, listingStatus: "DRAFT" } });
    });
  }
  return { terminated: due.length };
}
