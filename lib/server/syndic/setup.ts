import "server-only";
import type { CoproLotType } from "@/lib/generated/prisma/enums";
import { checkKey, checkOwnerShares } from "@/lib/syndic/allocation";
import { settingsSchema, SYNDIC_DEFAULTS, type SyndicSettings } from "@/lib/syndic/params";
import { docLocale, docMessages, fill, isDocLocale, type DocLocale } from "@/lib/i18n/documents";
import { notifier } from "@/lib/notifications";
import { createInvitation, lockMembers } from "../admin/users";
import { shareInvitation, type IssuedLink } from "../admin/invitation-link";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { dayOf, findCopro, isIsoDay, isoOf, lotCollator, syndicAudit, text, todayIso } from "./common";

/**
 * A copropriété's structure (V2-5), set up by the associés: the copropriété and its parameters, buildings, lots,
 * copropriétaires (and their accounts: invitation to the portal), who owns which lot and with which share, keys of
 * tantièmes. Every write is audited. A key is usable (calls, votes) only once its tantièmes add up to its declared total;
 * a lot receives a call only once its owners' shares add up to 100 %.
 */

export const LOT_TYPES = ["APARTMENT", "COMMERCIAL", "OFFICE", "PARKING", "STORAGE", "VILLA", "OTHER"] as const satisfies readonly CoproLotType[];

// ---------- Copropriétés ----------

export async function listCoproprietes(organizationId: string) {
  return db.copropriete.findMany({
    where: { organizationId },
    select: { id: true, name: true, address: true, city: true, _count: { select: { lots: true, owners: true, buildings: true } } },
    orderBy: { name: "asc" },
  });
}

export async function createCopropriete(actor: Authorized, input: { name: string; address: string; city: string; generalTotal: number }): Promise<{ id: string }> {
  const name = text(input.name, 2, 160, "Nom de la copropriété : 2 à 160 caractères.");
  const address = text(input.address, 0, 300, "Adresse : 300 caractères au maximum.");
  const city = text(input.city, 0, 80, "Ville : 80 caractères au maximum.");
  if (!Number.isSafeInteger(input.generalTotal) || input.generalTotal < 1 || input.generalTotal > 10_000_000) throw new AppError(422, "INVALID_TOTAL", "Total des tantièmes : un nombre entier positif (par exemple 1000 ou 10000).");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const c = await tx.copropriete.create({ data: { organizationId, name, address, city, ...SYNDIC_DEFAULTS, reminderDelaysDays: [...SYNDIC_DEFAULTS.reminderDelaysDays] }, select: { id: true } });
    await tx.coproKey.create({ data: { organizationId, coproprieteId: c.id, name: "Charges générales", kind: "GENERAL", totalTantiemes: input.generalTotal } });
    await syndicAudit(tx, actor, organizationId, c.id, "syndic.copropriete_created", "copropriete", c.id, { name, generalTotal: input.generalTotal });
    return c;
  });
}

export async function updateCoproInfo(actor: Authorized, id: string, input: { name: string; address: string; city: string }) {
  const name = text(input.name, 2, 160, "Nom de la copropriété : 2 à 160 caractères.");
  const address = text(input.address, 0, 300, "Adresse : 300 caractères au maximum.");
  const city = text(input.city, 0, 80, "Ville : 80 caractères au maximum.");
  await db.$transaction(async (tx) => {
    await findCopro(actor.organizationId, id, tx);
    await tx.copropriete.update({ where: { id }, data: { name, address, city } });
    await syndicAudit(tx, actor, actor.organizationId, id, "syndic.settings_updated", "copropriete", id, { name });
  });
}

/** The parameters (each a default to validate with a lawyer): calls, works fund, reminders, AG, transparency. */
export async function updateSettings(actor: Authorized, id: string, input: SyndicSettings) {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) throw new AppError(422, "INVALID_SETTINGS", "Paramètres invalides : vérifiez les valeurs saisies.");
  await db.$transaction(async (tx) => {
    const before = await findCopro(actor.organizationId, id, tx);
    await tx.copropriete.update({ where: { id }, data: parsed.data });
    const changed = Object.fromEntries(Object.entries(parsed.data).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k as keyof typeof before])));
    await syndicAudit(tx, actor, actor.organizationId, id, "syndic.settings_updated", "copropriete", id, { changed: Object.keys(changed) });
  });
}

// ---------- Buildings, lots ----------

export async function addBuilding(actor: Authorized, coproprieteId: string, nameInput: string) {
  const name = text(nameInput, 1, 80, "Nom du bâtiment : 1 à 80 caractères.");
  return db.$transaction(async (tx) => {
    await findCopro(actor.organizationId, coproprieteId, tx);
    if (await tx.coproBuilding.count({ where: { coproprieteId, name } })) throw new AppError(409, "DUPLICATE", "Ce nom est déjà pris dans la copropriété.");
    const b = await tx.coproBuilding.create({ data: { organizationId: actor.organizationId, coproprieteId, name }, select: { id: true } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.building_added", "copropriete", b.id, { name });
    return b;
  });
}

export interface LotInput {
  id?: string | null;
  number: string;
  type: CoproLotType;
  floor: number | null;
  surfaceM2: number | null;
  buildingId: string | null;
}

export async function saveLot(actor: Authorized, coproprieteId: string, input: LotInput): Promise<{ id: string }> {
  const number = text(input.number, 1, 40, "Numéro du lot : 1 à 40 caractères.");
  if (!(LOT_TYPES as readonly string[]).includes(input.type)) throw new AppError(422, "INVALID_FIELD", "Type de lot invalide.");
  if (input.floor !== null && (!Number.isSafeInteger(input.floor) || input.floor < -10 || input.floor > 200)) throw new AppError(422, "INVALID_FIELD", "Étage : un nombre entier entre -10 et 200.");
  if (input.surfaceM2 !== null && (!Number.isFinite(input.surfaceM2) || input.surfaceM2 <= 0 || input.surfaceM2 > 100_000)) throw new AppError(422, "INVALID_FIELD", "Surface : un nombre positif (m²).");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    await findCopro(organizationId, coproprieteId, tx);
    if (input.buildingId && !(await tx.coproBuilding.count({ where: { id: input.buildingId, coproprieteId } }))) throw new AppError(404, "NOT_FOUND", "Bâtiment introuvable.");
    const dup = await tx.coproLot.findFirst({ where: { coproprieteId, number, ...(input.id && { id: { not: input.id } }) }, select: { id: true } });
    if (dup) throw new AppError(409, "DUPLICATE", "Ce numéro de lot existe déjà dans la copropriété.");
    const data = { number, type: input.type, floor: input.floor, surfaceM2: input.surfaceM2, buildingId: input.buildingId };
    let id: string;
    if (input.id) {
      const found = await tx.coproLot.findFirst({ where: { id: input.id, coproprieteId, organizationId }, select: { id: true } });
      if (!found) throw new AppError(404, "NOT_FOUND", "Lot introuvable.");
      await tx.coproLot.update({ where: { id: found.id }, data });
      id = found.id;
    } else id = (await tx.coproLot.create({ data: { organizationId, coproprieteId, ...data }, select: { id: true } })).id;
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.lot_saved", "copro_lot", id, { number, created: !input.id });
    return { id };
  });
}

/** A lot that never received a call or a vote can be removed. */
export async function deleteLot(actor: Authorized, coproprieteId: string, lotId: string) {
  await db.$transaction(async (tx) => {
    const lot = await tx.coproLot.findFirst({ where: { id: lotId, coproprieteId, organizationId: actor.organizationId }, select: { id: true, number: true, _count: { select: { callItems: true, votes: true } } } });
    if (!lot) throw new AppError(404, "NOT_FOUND", "Lot introuvable.");
    if (lot._count.callItems || lot._count.votes) throw new AppError(409, "LOT_USED", "Ce lot a déjà reçu des appels ou des votes : il ne peut plus être supprimé.");
    await tx.coproLot.delete({ where: { id: lot.id } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.lot_deleted", "copro_lot", lot.id, { number: lot.number });
  });
}

// ---------- Keys of tantièmes ----------

export async function saveKey(actor: Authorized, coproprieteId: string, input: { id?: string | null; name: string; totalTantiemes: number; buildingId: string | null }): Promise<{ id: string }> {
  const name = text(input.name, 2, 80, "Nom de la clé : 2 à 80 caractères.");
  if (!Number.isSafeInteger(input.totalTantiemes) || input.totalTantiemes < 1 || input.totalTantiemes > 10_000_000) throw new AppError(422, "INVALID_TOTAL", "Total des tantièmes : un nombre entier positif (par exemple 1000 ou 10000).");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    await findCopro(organizationId, coproprieteId, tx);
    if (input.buildingId && !(await tx.coproBuilding.count({ where: { id: input.buildingId, coproprieteId } }))) throw new AppError(404, "NOT_FOUND", "Bâtiment introuvable.");
    const dup = await tx.coproKey.findFirst({ where: { coproprieteId, name, ...(input.id && { id: { not: input.id } }) }, select: { id: true } });
    if (dup) throw new AppError(409, "DUPLICATE", "Ce nom est déjà pris dans la copropriété.");
    let id: string;
    if (input.id) {
      const k = await tx.coproKey.findFirst({ where: { id: input.id, coproprieteId, organizationId }, select: { id: true } });
      if (!k) throw new AppError(404, "NOT_FOUND", "Clé de répartition introuvable.");
      await tx.coproKey.update({ where: { id: k.id }, data: { name, totalTantiemes: input.totalTantiemes, buildingId: input.buildingId } });
      id = k.id;
    } else id = (await tx.coproKey.create({ data: { organizationId, coproprieteId, name, kind: "SPECIAL", totalTantiemes: input.totalTantiemes, buildingId: input.buildingId }, select: { id: true } })).id;
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.key_saved", "copro_key", id, { name, totalTantiemes: input.totalTantiemes });
    return { id };
  });
}

/** Replaces a key's tantièmes (lots not listed, or at 0, have none). The sum is checked, not required, here. */
export async function setTantiemes(actor: Authorized, coproprieteId: string, keyId: string, values: ReadonlyMap<string, number>) {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const key = await tx.coproKey.findFirst({ where: { id: keyId, coproprieteId, organizationId }, select: { id: true, totalTantiemes: true, name: true } });
    if (!key) throw new AppError(404, "NOT_FOUND", "Clé de répartition introuvable.");
    const lots = new Set((await tx.coproLot.findMany({ where: { coproprieteId }, select: { id: true } })).map((l) => l.id));
    for (const [lotId, v] of values) {
      if (!lots.has(lotId)) throw new AppError(404, "NOT_FOUND", "Lot introuvable.");
      if (!Number.isSafeInteger(v) || v < 0 || v > 10_000_000) throw new AppError(422, "INVALID_FIELD", "Tantièmes : des nombres entiers positifs ou nuls.");
    }
    await tx.coproTantieme.deleteMany({ where: { keyId } });
    const rows = [...values].filter(([, v]) => v > 0).map(([lotId, tantiemes]) => ({ organizationId, keyId, lotId, tantiemes }));
    if (rows.length) await tx.coproTantieme.createMany({ data: rows });
    const check = checkKey(key.totalTantiemes, rows.map((r) => r.tantiemes));
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.tantiemes_set", "copro_key", keyId, { name: key.name, sum: check.sum, total: check.total });
    return check;
  });
}

// ---------- Copropriétaires ----------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function saveOwner(actor: Authorized, coproprieteId: string, input: { id?: string | null; name: string; email: string; phone: string; locale?: DocLocale | null }): Promise<{ id: string }> {
  const name = text(input.name, 2, 120, "Nom du copropriétaire : 2 à 120 caractères.");
  const email = input.email.trim().toLowerCase();
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) throw new AppError(422, "INVALID_FIELD", "Adresse e-mail invalide.");
  const phone = input.phone.trim();
  if (phone && !/^[+\d][\d\s().-]{5,29}$/.test(phone)) throw new AppError(422, "INVALID_FIELD", "Téléphone invalide (chiffres, espaces, + au début).");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    await findCopro(organizationId, coproprieteId, tx);
    let id: string;
    // The language of the documents sent to this copropriétaire (convocation, appels, relances); kept when not given.
    if (input.locale != null && !isDocLocale(input.locale)) throw new AppError(422, "INVALID_FIELD", "Langue des documents invalide.");
    const data = { name, email: email || null, phone: phone || null, ...(input.locale && { locale: input.locale }) };
    if (input.id) {
      const o = await tx.coproOwner.findFirst({ where: { id: input.id, coproprieteId, organizationId }, select: { id: true } });
      if (!o) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
      await tx.coproOwner.update({ where: { id: o.id }, data });
      id = o.id;
    } else id = (await tx.coproOwner.create({ data: { organizationId, coproprieteId, ...data }, select: { id: true } })).id;
    // The name only: an e-mail or a phone is personal data, never journaled.
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.owner_saved", "copro_owner", id, { created: !input.id });
    return { id };
  });
}

export async function setCouncil(actor: Authorized, coproprieteId: string, ownerId: string, council: boolean) {
  await db.$transaction(async (tx) => {
    const o = await tx.coproOwner.findFirst({ where: { id: ownerId, coproprieteId, organizationId: actor.organizationId }, select: { id: true } });
    if (!o) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
    await tx.coproOwner.update({ where: { id: o.id }, data: { council } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.owner_saved", "copro_owner", o.id, { council });
  });
}

/** Who owns a lot and with which share (basis points adding up to 10 000), replacing the previous owners. */
export async function setOwnership(actor: Authorized, coproprieteId: string, lotId: string, owners: { ownerId: string; shareBps: number }[]) {
  if (!checkOwnerShares(owners) || new Set(owners.map((o) => o.ownerId)).size !== owners.length) throw new AppError(422, "INVALID_SHARES", "Les quotes-parts des propriétaires du lot doivent faire 100 % au total.");
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const lot = await tx.coproLot.findFirst({ where: { id: lotId, coproprieteId, organizationId }, select: { id: true, number: true } });
    if (!lot) throw new AppError(404, "NOT_FOUND", "Lot introuvable.");
    const found = await tx.coproOwner.count({ where: { id: { in: owners.map((o) => o.ownerId) }, coproprieteId } });
    if (found !== owners.length) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
    // A correction keeps the day the lot was acquired (a sale is recorded with recordSale, which dates the change).
    const current = await tx.coproOwnership.findFirst({ where: { lotId, since: { not: null } }, orderBy: { since: "desc" }, select: { since: true } });
    await tx.coproOwnership.deleteMany({ where: { lotId } });
    await tx.coproOwnership.createMany({ data: owners.map((o) => ({ organizationId, lotId, ownerId: o.ownerId, shareBps: o.shareBps, since: current?.since ?? null })) });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.ownership_set", "copro_lot", lotId, { number: lot.number, owners: owners.map((o) => ({ ownerId: o.ownerId, shareBps: o.shareBps })) });
  });
}

/**
 * A sale of the lot (« mutation ») on `date` (yyyy-MM-dd, the buyer's first day, today at the latest): the owners so
 * far are kept in copro_ownership_periods up to the day before, the buyers become the lot's owners since that day.
 * From then on a call whose issue date is that day or later goes to the buyers, and the year-end regularisation is
 * split between the successive owners pro rata temporis (lib/syndic/allocation.ts — « à faire valider par un
 * juriste », docs/SYNDIC.md). Calls already issued are not changed. Journaled.
 */
export async function recordSale(actor: Authorized, coproprieteId: string, lotId: string, input: { date: string; owners: { ownerId: string; shareBps: number }[] }, today = todayIso()) {
  const { owners, date } = input;
  if (!isIsoDay(date) || date > today) throw new AppError(422, "INVALID_DATE", "Date de la vente : aujourd'hui ou une date passée.");
  if (!checkOwnerShares(owners) || new Set(owners.map((o) => o.ownerId)).size !== owners.length) throw new AppError(422, "INVALID_SHARES", "Les quotes-parts des propriétaires du lot doivent faire 100 % au total.");
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; number: string }[]>`SELECT "id", "number" FROM "copro_lots" WHERE "id" = ${lotId} AND "coproprieteId" = ${coproprieteId} AND "organizationId" = ${organizationId} FOR UPDATE`;
    const lot = rows[0];
    if (!lot) throw new AppError(404, "NOT_FOUND", "Lot introuvable.");
    const found = await tx.coproOwner.count({ where: { id: { in: owners.map((o) => o.ownerId) }, coproprieteId } });
    if (found !== owners.length) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
    const current = await tx.coproOwnership.findMany({ where: { lotId }, select: { ownerId: true, shareBps: true, since: true }, orderBy: { ownerId: "asc" } });
    if (current.length && !checkOwnerShares(current)) throw new AppError(422, "INVALID_SHARES", "Corrigez d'abord les propriétaires actuels du lot : leurs quotes-parts ne font pas 100 %.");
    const since = current.map((c) => c.since).filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const lastPast = await tx.coproOwnershipPeriod.findFirst({ where: { lotId }, orderBy: { endDate: "desc" }, select: { endDate: true } });
    if ((since && date <= isoOf(since)) || (lastPast && date <= isoOf(lastPast.endDate))) throw new AppError(422, "INVALID_DATE", "La date de la vente doit suivre le dernier changement de propriétaire du lot.");
    const dayBefore = new Date(dayOf(date).getTime() - 86_400_000);
    if (current.length) await tx.coproOwnershipPeriod.createMany({ data: current.map((c) => ({ organizationId, lotId, ownerId: c.ownerId, shareBps: c.shareBps, startDate: since, endDate: dayBefore, createdById: actor.user.id })) });
    await tx.coproOwnership.deleteMany({ where: { lotId } });
    await tx.coproOwnership.createMany({ data: owners.map((o) => ({ organizationId, lotId, ownerId: o.ownerId, shareBps: o.shareBps, since: dayOf(date) })) });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.lot_sold", "copro_lot", lotId, { number: lot.number, date, from: current.map((c) => ({ ownerId: c.ownerId, shareBps: c.shareBps })), to: owners.map((o) => ({ ownerId: o.ownerId, shareBps: o.shareBps })) });
  });
}

/**
 * Gives a copropriétaire access to the portal: an account of the organization that is already a COOWNER with the same
 * e-mail is linked at once (told by e-mail); otherwise an invitation (role COOWNER, for this copropriétaire) is
 * created and its link returned, as for any invitation (lib/server/admin/invitation-link.ts).
 */
export async function giveCoownerAccess(actor: Authorized, coproprieteId: string, ownerId: string): Promise<{ linked: true } | { issued: IssuedLink }> {
  const { organizationId } = actor;
  const owner = await db.coproOwner.findFirst({ where: { id: ownerId, coproprieteId, organizationId }, select: { id: true, email: true, phone: true, userId: true, name: true, locale: true, copropriete: { select: { name: true } } } });
  if (!owner) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
  if (owner.userId) throw new AppError(409, "COOWNER_LINKED", "Ce copropriétaire a déjà un accès à son espace.");
  if (!owner.email) throw new AppError(422, "NO_EMAIL", "Ajoutez d'abord l'adresse e-mail du copropriétaire.");
  const linked = await db.$transaction(async (tx) => {
    await lockMembers(tx, organizationId);
    const account = await tx.user.findFirst({ where: { email: owner.email!, organizationId, role: "COOWNER", deactivatedAt: null }, select: { id: true, portalLocale: true } });
    if (!account) return null;
    if (await tx.coproOwner.count({ where: { coproprieteId, userId: account.id } })) throw new AppError(409, "COOWNER_LINKED", "Ce copropriétaire a déjà un accès à son espace.");
    await tx.coproOwner.update({ where: { id: owner.id }, data: { userId: account.id } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.coowner_linked", "copro_owner", owner.id, { userId: account.id });
    return { portalLocale: account.portalLocale };
  });
  if (linked) {
    const m = docMessages(docLocale(linked.portalLocale, owner.locale)).mail.syndic.access;
    await notifier()
      .send({ kind: "syndic-access", to: { email: owner.email, name: owner.name }, subject: fill(m.subject, { copro: owner.copropriete.name }), text: fill(m.text, { copro: owner.copropriete.name }), channels: ["email"] })
      .catch(() => null);
    return { linked: true };
  }
  const inv = await createInvitation(actor, { email: owner.email, phone: owner.phone, role: "COOWNER", coproOwnerId: owner.id });
  return { issued: await shareInvitation(actor, inv) };
}

// ---------- Structure view ----------

export interface KeyView {
  id: string;
  name: string;
  kind: "GENERAL" | "SPECIAL";
  buildingId: string | null;
  buildingName: string | null;
  totalTantiemes: number;
  sum: number;
  ok: boolean;
  diff: number;
}

/** Everything the associés' pages of a copropriété's structure show. */
export async function coproStructure(organizationId: string, coproprieteId: string) {
  const copro = await findCopro(organizationId, coproprieteId);
  const [buildings, lots, keys, owners, invitations] = await Promise.all([
    db.coproBuilding.findMany({ where: { coproprieteId, organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.coproLot.findMany({
      where: { coproprieteId, organizationId },
      select: { id: true, number: true, type: true, floor: true, surfaceM2: true, buildingId: true, building: { select: { name: true } }, ownerships: { select: { ownerId: true, shareBps: true, since: true, owner: { select: { name: true } } }, orderBy: { ownerId: "asc" } }, ownershipPeriods: { select: { shareBps: true, startDate: true, endDate: true, owner: { select: { name: true } } }, orderBy: [{ endDate: "desc" }, { ownerId: "asc" }] }, tantiemes: { select: { keyId: true, tantiemes: true } } },
    }),
    db.coproKey.findMany({ where: { coproprieteId, organizationId }, orderBy: [{ kind: "asc" }, { name: "asc" }], select: { id: true, name: true, kind: true, buildingId: true, building: { select: { name: true } }, totalTantiemes: true, tantiemes: { select: { tantiemes: true } } } }),
    db.coproOwner.findMany({ where: { coproprieteId, organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, phone: true, locale: true, council: true, userId: true, ownerships: { select: { lot: { select: { number: true } }, shareBps: true } } } }),
    db.invitation.findMany({ where: { organizationId, coproOwner: { coproprieteId }, acceptedAt: null, revokedAt: null }, select: { id: true, coproOwnerId: true, expiresAt: true } }),
  ]);
  lots.sort((a, b) => lotCollator.compare(a.building?.name ?? "", b.building?.name ?? "") || lotCollator.compare(a.number, b.number));
  const keyViews: KeyView[] = keys.map((k) => {
    const c = checkKey(k.totalTantiemes, k.tantiemes.map((t) => t.tantiemes));
    return { id: k.id, name: k.name, kind: k.kind, buildingId: k.buildingId, buildingName: k.building?.name ?? null, totalTantiemes: k.totalTantiemes, sum: c.sum, ok: c.ok, diff: c.diff };
  });
  return {
    copro,
    buildings,
    keys: keyViews,
    lots: lots.map((l) => ({
      id: l.id,
      number: l.number,
      type: l.type,
      floor: l.floor,
      surfaceM2: l.surfaceM2,
      buildingId: l.buildingId,
      buildingName: l.building?.name ?? null,
      owners: l.ownerships.map((o) => ({ ownerId: o.ownerId, name: o.owner.name, shareBps: o.shareBps })),
      /** The day the current owners acquired the lot (a recorded sale), and the owners before them (latest first). */
      since: l.ownerships.map((o) => o.since).find((d) => d !== null) ? isoOf(l.ownerships.map((o) => o.since).find((d) => d !== null)!) : null,
      history: l.ownershipPeriods.map((p) => ({ name: p.owner.name, shareBps: p.shareBps, start: p.startDate ? isoOf(p.startDate) : null, end: isoOf(p.endDate) })),
      sharesOk: checkOwnerShares(l.ownerships),
      tantiemes: Object.fromEntries(l.tantiemes.map((t) => [t.keyId, t.tantiemes])) as Record<string, number>,
    })),
    owners: owners.map((o) => ({
      id: o.id,
      name: o.name,
      email: o.email,
      phone: o.phone,
      locale: o.locale,
      council: o.council,
      hasAccount: !!o.userId,
      invitationPending: invitations.some((i) => i.coproOwnerId === o.id && i.expiresAt > new Date()),
      lots: o.ownerships.map((x) => ({ number: x.lot.number, shareBps: x.shareBps })).sort((a, b) => lotCollator.compare(a.number, b.number)),
    })),
  };
}
