import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { AutoMessageTrigger } from "@/lib/generated/prisma/enums";
import { DEFAULT_TEMPLATES } from "@/lib/messaging/defaults";
import type { TemplateInput } from "@/lib/messaging/form";
import { TRIGGERS } from "@/lib/messaging/labels";
import { audit } from "@/lib/messaging/store";
import { readTexts } from "@/lib/messaging/template";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Message templates and the homes' automatic-message settings (Lot 8), associés only (the actions check it). Every
 * query takes the caller's organization: another organization's template or home is « introuvable ». Changing a
 * template's time or turning it on applies to the stays already planned at the worker's next run (every 10 minutes:
 * lib/server/messaging/auto.ts ensurePlans), or at once for a stay written meanwhile.
 */

const templateNotFound = () => new AppError(404, "NOT_FOUND", "Modèle introuvable.");

export async function listTemplates(organizationId: string) {
  const rows = await db.messageTemplate.findMany({ where: { organizationId }, orderBy: [{ position: "asc" }, { name: "asc" }] });
  const auto = TRIGGERS.map((trigger) => rows.find((r) => r.trigger === trigger) ?? null);
  return {
    auto: TRIGGERS.map((trigger, i) => ({ trigger, template: auto[i] && { ...auto[i]!, bodies: readTexts(auto[i]!.bodies), subjects: readTexts(auto[i]!.subjects) } })),
    replies: rows.filter((r) => r.trigger === null).map((r) => ({ ...r, bodies: readTexts(r.bodies), subjects: readTexts(r.subjects) })),
  };
}

export async function getTemplate(organizationId: string, id: string) {
  const t = await db.messageTemplate.findFirst({ where: { id, organizationId } });
  return t ? { ...t, bodies: readTexts(t.bodies), subjects: readTexts(t.subjects) } : null;
}

const data = (i: TemplateInput) => ({
  name: i.name,
  bodies: i.bodies as Prisma.InputJsonObject,
  subjects: i.subjects as Prisma.InputJsonObject,
  enabled: i.enabled,
  sendAtMinutes: i.trigger && i.trigger !== "BOOKING_CONFIRMED" ? i.sendAtMinutes : null,
  channel: i.channel,
});

export async function saveTemplate(actor: Authorized, id: string | null, input: TemplateInput): Promise<{ id: string }> {
  return db.$transaction(async (tx) => {
    if (id) {
      const t = await tx.messageTemplate.findFirst({ where: { id, organizationId: actor.organizationId } });
      if (!t) throw templateNotFound();
      // The moment of a template doesn't change (one per trigger); a reply stays a reply.
      const d = data({ ...input, trigger: t.trigger });
      await tx.messageTemplate.update({ where: { id }, data: d });
      const changed = (Object.keys(d) as (keyof typeof d)[]).filter((k) => JSON.stringify(d[k]) !== JSON.stringify(t[k]));
      await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message_template.updated", targetType: "message_template", targetId: id, details: { trigger: t.trigger, fields: changed, enabled: d.enabled, sendAtMinutes: d.sendAtMinutes, channel: d.channel } });
      return { id };
    }
    if (input.trigger && (await tx.messageTemplate.findFirst({ where: { organizationId: actor.organizationId, trigger: input.trigger }, select: { id: true } }))) {
      throw new AppError(409, "TEMPLATE_EXISTS", "Ce moment a déjà son modèle : modifiez-le.");
    }
    const created = await tx.messageTemplate.create({ data: { organizationId: actor.organizationId, trigger: input.trigger, ...data(input), position: input.trigger ? TRIGGERS.indexOf(input.trigger) : 100 } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message_template.created", targetType: "message_template", targetId: created.id, details: { trigger: input.trigger, enabled: input.enabled } });
    return { id: created.id };
  });
}

export async function deleteTemplate(actor: Authorized, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const t = await tx.messageTemplate.findFirst({ where: { id, organizationId: actor.organizationId }, select: { id: true, trigger: true } });
    if (!t) throw templateNotFound();
    await tx.messageTemplate.delete({ where: { id } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message_template.deleted", targetType: "message_template", targetId: id, details: { trigger: t.trigger } });
  });
}

/** « Créer les modèles par défaut »: Sigma's templates for the moments and replies the organization doesn't have yet. */
export async function createDefaultTemplates(actor: Authorized): Promise<number> {
  return db.$transaction(async (tx) => {
    const existing = await tx.messageTemplate.findMany({ where: { organizationId: actor.organizationId }, select: { trigger: true, name: true } });
    let n = 0;
    for (const [i, t] of DEFAULT_TEMPLATES.entries()) {
      if (t.trigger ? existing.some((e) => e.trigger === t.trigger) : existing.some((e) => e.trigger === null && e.name === t.name)) continue;
      const c = await tx.messageTemplate.create({ data: { organizationId: actor.organizationId, trigger: t.trigger, name: t.name, bodies: t.bodies, subjects: t.subjects, channel: t.channel ?? "AUTO", enabled: true, position: i } });
      await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message_template.created", targetType: "message_template", targetId: c.id, details: { trigger: t.trigger, defaults: true } });
      n += 1;
    }
    return n;
  });
}

export async function listingAutoSettings(organizationId: string) {
  return db.listing.findMany({ where: { organizationId, category: "HOME" }, orderBy: { title: "asc" }, select: { id: true, title: true, autoMessagesEnabled: true, autoMessagesOff: true } });
}

export async function setListingAutoMessages(actor: Authorized, listingId: string, enabled: boolean, off: readonly AutoMessageTrigger[]): Promise<void> {
  await db.$transaction(async (tx) => {
    const l = await tx.listing.findFirst({ where: { id: listingId, organizationId: actor.organizationId, category: "HOME" }, select: { id: true, autoMessagesEnabled: true, autoMessagesOff: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    const list = TRIGGERS.filter((t) => off.includes(t));
    if (l.autoMessagesEnabled === enabled && JSON.stringify(l.autoMessagesOff) === JSON.stringify(list)) return;
    await tx.listing.update({ where: { id: l.id }, data: { autoMessagesEnabled: enabled, autoMessagesOff: { set: list } } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "listing.auto_messages_updated", targetType: "listing", targetId: l.id, details: { from: { enabled: l.autoMessagesEnabled, off: l.autoMessagesOff }, to: { enabled, off: list } } });
  });
}
