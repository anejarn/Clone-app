import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { CoproAssemblyKind, CoproMajority, CoproVoteChoice } from "@/lib/generated/prisma/enums";
import { notifier } from "@/lib/notifications";
import { checkKey } from "@/lib/syndic/allocation";
import { renderConvocationPdf, renderMinutesPdf, type AssemblyPdfInput, type OrgHeader } from "@/lib/syndic/pdf";
import { tally, type TallyResult } from "@/lib/syndic/votes";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { findCopro, lotCollator, syndicAudit, text } from "./common";
import { membership, type CoownerViewer } from "./coowner";
import { dropCoproFile, putCoproFile } from "./files";

/**
 * Assemblées générales (V2-5). The associés write the agenda (resolutions: title, text, the key whose tantièmes weigh
 * the votes, the majority and its thresholds — defaults from the copropriété's parameters, « à faire valider par un
 * juriste »), attach documents, then convene: the vote window is set and every copropriétaire with an e-mail gets the
 * convocation PDF through the notifier. Copropriétaires vote from their portal, once per lot and resolution (for,
 * against, abstention), weighted by the lot's tantièmes; a vote is never changed (database trigger) and is journaled.
 * Closing computes every result on the server (lib/syndic/votes.ts) and freezes it on the resolution; the procès-verbal
 * PDF is drawn from those frozen results. Proxies (pouvoirs) are not supported in this version (docs/SYNDIC.md).
 */

export const MAJORITIES = ["SIMPLE", "ABSOLUTE", "QUALIFIED", "DOUBLE", "UNANIMITY"] as const satisfies readonly CoproMajority[];
export const VOTE_CHOICES = ["FOR", "AGAINST", "ABSTAIN"] as const satisfies readonly CoproVoteChoice[];

const assemblyNotFound = () => new AppError(404, "NOT_FOUND", "Assemblée introuvable.");

async function draftAssembly(tx: Prisma.TransactionClient, organizationId: string, coproprieteId: string, assemblyId: string) {
  const a = await tx.coproAssembly.findFirst({ where: { id: assemblyId, coproprieteId, organizationId }, select: { id: true, status: true } });
  if (!a) throw assemblyNotFound();
  if (a.status !== "DRAFT") throw new AppError(409, "ASSEMBLY_CONVENED", "L'assemblée est convoquée : son ordre du jour ne se modifie plus.");
  return a;
}

export async function createAssembly(actor: Authorized, coproprieteId: string, input: { title: string; kind: CoproAssemblyKind; scheduledAt: Date; place: string; visioUrl: string }): Promise<{ id: string }> {
  const title = text(input.title, 3, 160, "Titre : 3 à 160 caractères.");
  const place = text(input.place, 0, 300, "Lieu : 300 caractères au maximum.");
  const visio = input.visioUrl.trim();
  if (visio && (!/^https:\/\/[^\s]+$/.test(visio) || visio.length > 500)) throw new AppError(422, "INVALID_FIELD", "Lien de visioconférence : une adresse https://…");
  if (!place && !visio) throw new AppError(422, "INVALID_FIELD", "Indiquez un lieu ou un lien de visioconférence.");
  if (!(input.scheduledAt instanceof Date) || Number.isNaN(input.scheduledAt.getTime())) throw new AppError(422, "INVALID_DATE", "Date de l'assemblée invalide.");
  if (input.kind !== "ORDINARY" && input.kind !== "EXTRAORDINARY") throw new AppError(422, "INVALID_FIELD", "Type d'assemblée invalide.");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const copro = await findCopro(organizationId, coproprieteId, tx);
    const a = await tx.coproAssembly.create({ data: { organizationId, coproprieteId, title, kind: input.kind, scheduledAt: input.scheduledAt, place, visioUrl: visio || null, quorumBps: copro.quorumBps }, select: { id: true } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.assembly_created", "copro_assembly", a.id, { title, kind: input.kind });
    return a;
  });
}

export async function setAssemblyQuorum(actor: Authorized, coproprieteId: string, assemblyId: string, quorumBps: number) {
  if (!Number.isSafeInteger(quorumBps) || quorumBps < 0 || quorumBps > 10_000) throw new AppError(422, "INVALID_FIELD", "Quorum invalide.");
  await db.$transaction(async (tx) => {
    await draftAssembly(tx, actor.organizationId, coproprieteId, assemblyId);
    await tx.coproAssembly.update({ where: { id: assemblyId }, data: { quorumBps } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.assembly_created", "copro_assembly", assemblyId, { quorumBps });
  });
}

export interface ResolutionInput {
  title: string;
  description: string;
  keyId: string | null;
  majority: CoproMajority;
  thresholdBps: number | null;
  headcountBps: number | null;
}

export async function addResolution(actor: Authorized, coproprieteId: string, assemblyId: string, input: ResolutionInput): Promise<{ id: string }> {
  const title = text(input.title, 3, 300, "Titre de la résolution : 3 à 300 caractères.");
  const description = text(input.description, 0, 4000, "Texte de la résolution : 4000 caractères au maximum.");
  if (!(MAJORITIES as readonly string[]).includes(input.majority)) throw new AppError(422, "INVALID_FIELD", "Majorité invalide.");
  for (const v of [input.thresholdBps, input.headcountBps]) if (v !== null && (!Number.isSafeInteger(v) || v < 1 || v > 10_000)) throw new AppError(422, "INVALID_FIELD", "Seuil invalide (1 à 100 %).");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const copro = await findCopro(organizationId, coproprieteId, tx);
    await draftAssembly(tx, organizationId, coproprieteId, assemblyId);
    const key = input.keyId ? await tx.coproKey.findFirst({ where: { id: input.keyId, coproprieteId }, select: { id: true } }) : await tx.coproKey.findFirst({ where: { coproprieteId, kind: "GENERAL" }, select: { id: true } });
    if (!key) throw new AppError(404, "NOT_FOUND", "Clé de répartition introuvable.");
    const defaults: Record<CoproMajority, [number | null, number | null]> = {
      SIMPLE: [null, null],
      ABSOLUTE: [copro.absoluteThresholdBps, null],
      QUALIFIED: [copro.qualifiedThresholdBps, null],
      DOUBLE: [copro.doubleThresholdBps, copro.doubleHeadcountBps],
      UNANIMITY: [null, null],
    };
    const [dt, dh] = defaults[input.majority];
    const thresholdBps = dt === null ? null : (input.thresholdBps ?? dt);
    const headcountBps = dh === null ? null : (input.headcountBps ?? dh);
    const last = await tx.coproResolution.findFirst({ where: { assemblyId }, orderBy: { position: "desc" }, select: { position: true } });
    const r = await tx.coproResolution.create({ data: { organizationId, assemblyId, position: (last?.position ?? 0) + 1, title, description, keyId: key.id, majority: input.majority, thresholdBps, headcountBps }, select: { id: true } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.resolution_added", "copro_assembly", assemblyId, { resolutionId: r.id, majority: input.majority, thresholdBps, headcountBps });
    return r;
  });
}

export async function deleteResolution(actor: Authorized, coproprieteId: string, assemblyId: string, resolutionId: string) {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    await draftAssembly(tx, organizationId, coproprieteId, assemblyId);
    const r = await tx.coproResolution.findFirst({ where: { id: resolutionId, assemblyId }, select: { id: true, position: true } });
    if (!r) throw new AppError(404, "NOT_FOUND", "Résolution introuvable.");
    await tx.coproResolution.delete({ where: { id: r.id } });
    // Renumber the following ones (two steps: (assemblyId, position) is unique).
    const after = await tx.coproResolution.findMany({ where: { assemblyId, position: { gt: r.position } }, orderBy: { position: "asc" }, select: { id: true, position: true } });
    for (const x of after) await tx.coproResolution.update({ where: { id: x.id }, data: { position: -x.position } });
    for (const x of after) await tx.coproResolution.update({ where: { id: x.id }, data: { position: x.position - 1 } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.resolution_deleted", "copro_assembly", assemblyId, { resolutionId });
  });
}

export async function addAssemblyDocument(actor: Authorized, coproprieteId: string, assemblyId: string, titleInput: string, bytes: Uint8Array) {
  const title = text(titleInput, 1, 160, "Titre du document : 1 à 160 caractères.");
  const { organizationId } = actor;
  const a = await db.coproAssembly.findFirst({ where: { id: assemblyId, coproprieteId, organizationId }, select: { id: true, status: true } });
  if (!a) throw assemblyNotFound();
  if (a.status === "CLOSED" || a.status === "CANCELLED") throw new AppError(409, "ASSEMBLY_CLOSED", "Cette assemblée est close.");
  const stored = await putCoproFile(organizationId, coproprieteId, bytes);
  try {
    await db.$transaction(async (tx) => {
      const f = await tx.coproFile.create({ data: { organizationId, coproprieteId, kind: "ASSEMBLY_DOCUMENT", title, ...stored, assemblyId, uploadedById: actor.user.id }, select: { id: true } });
      await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.assembly_document_added", "copro_assembly", assemblyId, { fileId: f.id, title });
    });
  } catch (e) {
    await dropCoproFile(stored.fileKey);
    throw e;
  }
}

async function orgHeader(organizationId: string): Promise<OrgHeader> {
  const o = await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, legalName: true, legalAddress: true, ice: true } });
  return { name: o.name, legalName: o.legalName, legalAddress: o.legalAddress, ice: o.ice };
}

/** What the convocation and the PV show (from the database). */
async function assemblyPdfInput(organizationId: string, coproprieteId: string, assemblyId: string): Promise<AssemblyPdfInput & { status: string; closedAt: Date | null; resolutionRows: { position: number; result: Prisma.JsonValue }[] }> {
  const a = await db.coproAssembly.findFirst({
    where: { id: assemblyId, coproprieteId, organizationId },
    select: { title: true, kind: true, scheduledAt: true, place: true, visioUrl: true, voteOpensAt: true, voteClosesAt: true, quorumBps: true, status: true, closedAt: true, copropriete: { select: { name: true, address: true, city: true } }, resolutions: { orderBy: { position: "asc" }, select: { position: true, title: true, description: true, majority: true, thresholdBps: true, headcountBps: true, result: true, key: { select: { name: true } } } }, files: { orderBy: { createdAt: "asc" }, select: { title: true } } },
  });
  if (!a) throw assemblyNotFound();
  return {
    organization: await orgHeader(organizationId),
    copropriete: a.copropriete,
    assembly: { title: a.title, kind: a.kind, scheduledAt: a.scheduledAt, place: a.place, visioUrl: a.visioUrl, voteOpensAt: a.voteOpensAt, voteClosesAt: a.voteClosesAt, quorumBps: a.quorumBps },
    resolutions: a.resolutions.map((r) => ({ position: r.position, title: r.title, description: r.description, keyName: r.key.name, majority: r.majority, thresholdBps: r.thresholdBps, headcountBps: r.headcountBps })),
    documents: a.files.map((f) => f.title),
    status: a.status,
    closedAt: a.closedAt,
    resolutionRows: a.resolutions.map((r) => ({ position: r.position, result: r.result })),
  };
}

export async function convocationPdf(organizationId: string, coproprieteId: string, assemblyId: string, addressee: { name: string; lots: string[] } | null = null): Promise<Uint8Array | null> {
  const d = await assemblyPdfInput(organizationId, coproprieteId, assemblyId);
  if (d.status === "DRAFT" && addressee) return null;
  return renderConvocationPdf({ ...d, addressee }, new Date());
}

/** The procès-verbal, once the assembly is closed (null before). */
export async function minutesPdf(organizationId: string, coproprieteId: string, assemblyId: string): Promise<Uint8Array | null> {
  const d = await assemblyPdfInput(organizationId, coproprieteId, assemblyId);
  if (d.status !== "CLOSED" || !d.closedAt) return null;
  const lotsTotal = await db.coproLot.count({ where: { coproprieteId, organizationId } });
  const results = d.resolutionRows.map((r) => ({ ...(r.result as unknown as TallyResult), position: r.position }));
  return renderMinutesPdf({ ...d, closedAt: d.closedAt, results, lotsTotal }, new Date());
}

/**
 * Convenes the assembly: vote window [opensAt, closesAt) (closing at the latest when the meeting starts), at least one
 * resolution, every key used valid, and the meeting at least `noticeDays` away (the copropriété's parameter, « à faire
 * valider par un juriste »). Each copropriétaire with an e-mail gets the convocation (PDF attached); returns how many
 * were delivered (none without an e-mail provider: the associés then share it by hand).
 */
export async function conveneAssembly(actor: Authorized, coproprieteId: string, assemblyId: string, input: { voteOpensAt: Date; voteClosesAt: Date }, now = new Date()): Promise<{ recipients: number; delivered: number }> {
  const { organizationId } = actor;
  const { voteOpensAt, voteClosesAt } = input;
  if ([voteOpensAt, voteClosesAt].some((d) => !(d instanceof Date) || Number.isNaN(d.getTime())) || voteClosesAt <= voteOpensAt) throw new AppError(422, "INVALID_DATE", "Fenêtre de vote invalide : la clôture doit suivre l'ouverture.");
  await db.$transaction(async (tx) => {
    const copro = await findCopro(organizationId, coproprieteId, tx);
    const a = await tx.coproAssembly.findFirst({ where: { id: assemblyId, coproprieteId, organizationId }, select: { id: true, status: true, scheduledAt: true, resolutions: { select: { keyId: true } } } });
    if (!a) throw assemblyNotFound();
    if (a.status !== "DRAFT") throw new AppError(409, "ASSEMBLY_CONVENED", "L'assemblée est convoquée : son ordre du jour ne se modifie plus.");
    if (a.resolutions.length === 0) throw new AppError(422, "NO_RESOLUTION", "Ajoutez au moins une résolution à l'ordre du jour.");
    if (voteClosesAt > a.scheduledAt) throw new AppError(422, "INVALID_DATE", "Le vote électronique doit se clore au plus tard à l'heure de l'assemblée.");
    if (voteClosesAt <= now) throw new AppError(422, "INVALID_DATE", "La clôture du vote doit être dans le futur.");
    if (a.scheduledAt.getTime() - now.getTime() < copro.noticeDays * 86_400_000) throw new AppError(422, "NOTICE_TOO_SHORT", `Délai de convocation trop court : l'assemblée doit avoir lieu au moins ${copro.noticeDays} jours après l'envoi (paramètre de la copropriété).`);
    const keys = await tx.coproKey.findMany({ where: { id: { in: [...new Set(a.resolutions.map((r) => r.keyId))] } }, select: { name: true, totalTantiemes: true, tantiemes: { select: { tantiemes: true } } } });
    const bad = keys.find((k) => !checkKey(k.totalTantiemes, k.tantiemes.map((t) => t.tantiemes)).ok);
    if (bad) throw new AppError(422, "KEY_INVALID", `Les tantièmes de la clé « ${bad.name} » ne font pas ${bad.totalTantiemes} : corrigez-les avant de continuer.`);
    await tx.coproAssembly.update({ where: { id: a.id }, data: { status: "CONVENED", convenedAt: now, convenedById: actor.user.id, voteOpensAt, voteClosesAt } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.assembly_convened", "copro_assembly", a.id, { voteOpensAt: voteOpensAt.toISOString(), voteClosesAt: voteClosesAt.toISOString(), resolutions: a.resolutions.length });
  });
  const owners = await db.coproOwner.findMany({ where: { coproprieteId, organizationId }, select: { name: true, email: true, ownerships: { select: { lot: { select: { number: true } } } } } });
  const base = await assemblyPdfInput(organizationId, coproprieteId, assemblyId);
  let delivered = 0;
  let recipients = 0;
  for (const o of owners) {
    if (!o.email) continue;
    recipients += 1;
    const lots = o.ownerships.map((x) => x.lot.number).sort(lotCollator.compare);
    const pdf = await renderConvocationPdf({ ...base, addressee: { name: o.name, lots } }, now);
    const r = await notifier()
      .send({
        kind: "syndic-convocation",
        to: { email: o.email, name: o.name },
        subject: `${base.copropriete.name} : convocation — ${base.assembly.title}`,
        text: `Bonjour ${o.name}, vous êtes convoqué·e à l'assemblée générale « ${base.assembly.title} » de la copropriété ${base.copropriete.name}. La convocation est jointe ; le vote électronique est ouvert dans votre espace copropriétaire jusqu'à la date indiquée.`,
        channels: ["email"],
        attachments: [{ name: "convocation.pdf", contentType: "application/pdf", bytes: pdf }],
      })
      .catch(() => ({ delivered: false }));
    if (r.delivered) delivered += 1;
  }
  return { recipients, delivered };
}

/** Tantièmes of every lot in a key, and its owners (for the vote weights and the headcount). */
async function keyWeights(tx: Prisma.TransactionClient, keyId: string) {
  const k = await tx.coproKey.findUniqueOrThrow({ where: { id: keyId }, select: { totalTantiemes: true, tantiemes: { select: { lotId: true, tantiemes: true, lot: { select: { ownerships: { select: { ownerId: true } } } } } } } });
  const owners = new Set(k.tantiemes.filter((t) => t.tantiemes > 0).flatMap((t) => t.lot.ownerships.map((o) => o.ownerId)));
  return { total: k.totalTantiemes, weight: new Map(k.tantiemes.map((t) => [t.lotId, t.tantiemes])), totalOwners: owners.size };
}

/**
 * A copropriétaire votes on a resolution for one of their lots: the window must be open, the lot theirs (any share)
 * and with tantièmes in the resolution's key; once per lot (a co-owner of the same lot who comes second is refused).
 */
export async function castVote(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, input: { resolutionId: string; lotId: string; choice: CoproVoteChoice }, now = new Date()) {
  const m = await membership(viewer, coproprieteId);
  if (!(VOTE_CHOICES as readonly string[]).includes(input.choice)) throw new AppError(422, "INVALID_FIELD", "Choix de vote invalide.");
  const { organizationId } = viewer;
  await db.$transaction(async (tx) => {
    const r = await tx.coproResolution.findFirst({ where: { id: input.resolutionId, organizationId, assembly: { coproprieteId } }, select: { id: true, keyId: true, assembly: { select: { id: true, status: true, voteOpensAt: true, voteClosesAt: true } } } });
    if (!r) throw new AppError(404, "NOT_FOUND", "Résolution introuvable.");
    const a = r.assembly;
    if (a.status !== "CONVENED" || !a.voteOpensAt || !a.voteClosesAt || now < a.voteOpensAt || now >= a.voteClosesAt) throw new AppError(409, "VOTE_CLOSED", "Le vote n'est pas ouvert pour cette assemblée.");
    const owns = await tx.coproOwnership.count({ where: { lotId: input.lotId, ownerId: m.ownerId, lot: { coproprieteId } } });
    if (!owns) throw new AppError(404, "NOT_FOUND", "Lot introuvable.");
    const t = await tx.coproTantieme.findFirst({ where: { keyId: r.keyId, lotId: input.lotId }, select: { tantiemes: true } });
    if (!t || t.tantiemes <= 0) throw new AppError(422, "NO_TANTIEMES", "Ce lot n'a pas de tantièmes dans la clé de cette résolution : il ne vote pas sur elle.");
    if (await tx.coproVote.count({ where: { resolutionId: r.id, lotId: input.lotId } })) throw new AppError(409, "ALREADY_VOTED", "Un vote a déjà été exprimé pour ce lot sur cette résolution : il ne peut plus être modifié.");
    const v = await tx.coproVote.create({ data: { organizationId, coproprieteId, resolutionId: r.id, lotId: input.lotId, ownerId: m.ownerId, voterId: viewer.userId, choice: input.choice, weight: t.tantiemes, castAt: now }, select: { id: true } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.vote_cast", "copro_vote", v.id, { assemblyId: a.id, resolutionId: r.id, lotId: input.lotId, choice: input.choice, weight: t.tantiemes });
  }).catch((e: unknown) => {
    // Two clicks at once: the unique (resolution, lot) wins over the second.
    if ((e as { code?: string }).code === "P2002") throw new AppError(409, "ALREADY_VOTED", "Un vote a déjà été exprimé pour ce lot sur cette résolution : il ne peut plus être modifié.");
    throw e;
  });
}

/** The current tally of a resolution (server-side, from the votes cast). */
async function tallyResolution(tx: Prisma.TransactionClient, r: { id: string; keyId: string; majority: CoproMajority; thresholdBps: number | null; headcountBps: number | null }, quorumBps: number): Promise<TallyResult> {
  const [w, votes] = await Promise.all([keyWeights(tx, r.keyId), tx.coproVote.findMany({ where: { resolutionId: r.id }, select: { lotId: true, ownerId: true, choice: true, weight: true } })]);
  return tally({ majority: r.majority, thresholdBps: r.thresholdBps, headcountBps: r.headcountBps, quorumBps, totalWeight: w.total, totalOwners: Math.max(w.totalOwners, 1), votes });
}

/** Closes the vote (early if needed), computes and freezes every result. */
export async function closeAssembly(actor: Authorized, coproprieteId: string, assemblyId: string, now = new Date()) {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const a = await tx.coproAssembly.findFirst({ where: { id: assemblyId, coproprieteId, organizationId }, select: { id: true, status: true, quorumBps: true, voteClosesAt: true, resolutions: { orderBy: { position: "asc" }, select: { id: true, keyId: true, majority: true, thresholdBps: true, headcountBps: true } } } });
    if (!a) throw assemblyNotFound();
    if (a.status !== "CONVENED") throw new AppError(409, "ASSEMBLY_STATUS", "Seule une assemblée convoquée peut être close.");
    const results: { id: string; adopted: boolean }[] = [];
    for (const r of a.resolutions) {
      const res = await tallyResolution(tx, r, a.quorumBps);
      await tx.coproResolution.update({ where: { id: r.id }, data: { result: res as unknown as Prisma.InputJsonObject, adopted: res.adopted } });
      results.push({ id: r.id, adopted: res.adopted });
    }
    await tx.coproAssembly.update({ where: { id: a.id }, data: { status: "CLOSED", closedAt: now, closedById: actor.user.id, ...(a.voteClosesAt && a.voteClosesAt > now && { voteClosesAt: now }) } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.assembly_closed", "copro_assembly", a.id, { adopted: results.filter((r) => r.adopted).length, resolutions: results.length });
    return results;
  });
}

export async function cancelAssembly(actor: Authorized, coproprieteId: string, assemblyId: string) {
  await db.$transaction(async (tx) => {
    const a = await tx.coproAssembly.findFirst({ where: { id: assemblyId, coproprieteId, organizationId: actor.organizationId }, select: { id: true, status: true } });
    if (!a) throw assemblyNotFound();
    if (a.status === "CLOSED" || a.status === "CANCELLED") throw new AppError(409, "ASSEMBLY_STATUS", "Cette assemblée est déjà close ou annulée.");
    await tx.coproAssembly.update({ where: { id: a.id }, data: { status: "CANCELLED" } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.assembly_cancelled", "copro_assembly", a.id);
  });
}

export async function listAssemblies(organizationId: string, coproprieteId: string, opts: { hideDrafts?: boolean } = {}) {
  return db.coproAssembly.findMany({
    where: { coproprieteId, organizationId, ...(opts.hideDrafts && { status: { not: "DRAFT" } }) },
    orderBy: { scheduledAt: "desc" },
    select: { id: true, title: true, kind: true, status: true, scheduledAt: true, voteOpensAt: true, voteClosesAt: true, _count: { select: { resolutions: true } } },
  });
}

/** An assembly for the associés: agenda, documents, participation so far (or frozen results). */
export async function staffAssembly(organizationId: string, coproprieteId: string, assemblyId: string) {
  const a = await db.coproAssembly.findFirst({
    where: { id: assemblyId, coproprieteId, organizationId },
    select: { id: true, title: true, kind: true, status: true, scheduledAt: true, place: true, visioUrl: true, quorumBps: true, voteOpensAt: true, voteClosesAt: true, convenedAt: true, closedAt: true, resolutions: { orderBy: { position: "asc" }, select: { id: true, position: true, title: true, description: true, keyId: true, majority: true, thresholdBps: true, headcountBps: true, result: true, adopted: true, key: { select: { name: true, totalTantiemes: true } }, _count: { select: { votes: true } } } }, files: { orderBy: { createdAt: "asc" }, select: { id: true, title: true } } },
  });
  if (!a) return null;
  const live = a.status === "CONVENED" ? await db.$transaction(async (tx) => Promise.all(a.resolutions.map((r) => tallyResolution(tx, r, a.quorumBps)))) : null;
  return { ...a, resolutions: a.resolutions.map((r, i) => ({ ...r, result: (r.result as unknown as TallyResult | null) ?? null, live: live?.[i] ?? null })) };
}

/**
 * An assembly for a copropriétaire (not a draft): agenda, documents, their lots with their vote on each resolution, the
 * vote window; the results only once closed (no running tally while the vote is open).
 */
export async function coownerAssembly(viewer: CoownerViewer, coproprieteId: string, assemblyId: string, now = new Date()) {
  const m = await membership(viewer, coproprieteId);
  const a = await db.coproAssembly.findFirst({
    where: { id: assemblyId, coproprieteId, organizationId: viewer.organizationId, status: { not: "DRAFT" } },
    select: { id: true, title: true, kind: true, status: true, scheduledAt: true, place: true, visioUrl: true, quorumBps: true, voteOpensAt: true, voteClosesAt: true, closedAt: true, resolutions: { orderBy: { position: "asc" }, select: { id: true, position: true, title: true, description: true, keyId: true, majority: true, thresholdBps: true, headcountBps: true, result: true, adopted: true, key: { select: { name: true } } } }, files: { orderBy: { createdAt: "asc" }, select: { id: true, title: true } } },
  });
  if (!a) return null;
  const lots = await db.coproOwnership.findMany({ where: { ownerId: m.ownerId }, select: { lot: { select: { id: true, number: true, tantiemes: { select: { keyId: true, tantiemes: true } } } } } });
  const myLots = lots.map((l) => l.lot).sort((x, y) => lotCollator.compare(x.number, y.number));
  const votes = await db.coproVote.findMany({ where: { resolutionId: { in: a.resolutions.map((r) => r.id) }, lotId: { in: myLots.map((l) => l.id) } }, select: { resolutionId: true, lotId: true, choice: true, ownerId: true, castAt: true } });
  const open = a.status === "CONVENED" && !!a.voteOpensAt && !!a.voteClosesAt && now >= a.voteOpensAt && now < a.voteClosesAt;
  return {
    ...a,
    open,
    resolutions: a.resolutions.map((r) => ({
      ...r,
      result: a.status === "CLOSED" ? ((r.result as unknown as TallyResult | null) ?? null) : null,
      adopted: a.status === "CLOSED" ? r.adopted : null,
      lots: myLots.map((l) => {
        const weight = l.tantiemes.find((t) => t.keyId === r.keyId)?.tantiemes ?? 0;
        const v = votes.find((x) => x.resolutionId === r.id && x.lotId === l.id);
        return { lotId: l.id, number: l.number, weight, choice: v?.choice ?? null, byOther: !!v && v.ownerId !== m.ownerId };
      }),
    })),
  };
}
