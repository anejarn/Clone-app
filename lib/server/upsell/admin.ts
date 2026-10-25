import "server-only";
import type { ServiceCategory, StayAdjustment } from "@/lib/generated/prisma/enums";
import { readLocalized } from "@/lib/i18n/localized";
import type { UpsellSettingsInput } from "@/lib/upsell/form";
import { UPSELL_TRIGGERS, isUpsellTrigger, type UpsellTrigger } from "@/lib/upsell/moments";
import { upsellStats, type UpsellStats } from "@/lib/upsell/stats";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * « Ventes au bon moment » in the back-office (Lot 9b, Conciergerie → Ventes au bon moment, associés only): the
 * organization's moments (on/off, which catalogue services), the preparation time that decides whether an early
 * check-in / late check-out fits, the homes opted out, and the conversion (lib/upsell/stats.ts). Every function takes
 * the caller and touches only their organization; every change is audited in its transaction.
 */

export interface UpsellSettingsView {
  moments: { trigger: UpsellTrigger; enabled: boolean; serviceIds: string[]; message: "ON" | "OFF" | "NONE" }[];
  services: { id: string; title: string; category: ServiceCategory; active: boolean; stayAdjustment: StayAdjustment | null }[];
  homes: { id: string; title: string; upsellEnabled: boolean }[];
  prepMinutes: number;
}

export async function upsellSettingsView(actor: Authorized): Promise<UpsellSettingsView> {
  const organizationId = actor.organizationId;
  const [settings, services, homes, org, templates] = await Promise.all([
    db.upsellSetting.findMany({ where: { organizationId }, select: { trigger: true, enabled: true, serviceIds: true } }),
    db.service.findMany({ where: { organizationId }, select: { id: true, title: true, category: true, active: true, stayAdjustment: true }, orderBy: [{ category: "asc" }, { position: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: 200 }),
    db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true, upsellEnabled: true }, orderBy: [{ title: "asc" }, { id: "asc" }] }),
    db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { upsellPrepMinutes: true } }),
    db.messageTemplate.findMany({ where: { organizationId, trigger: { not: null } }, select: { trigger: true, enabled: true } }),
  ]);
  return {
    moments: UPSELL_TRIGGERS.map((trigger) => {
      const s = settings.find((x) => x.trigger === trigger);
      const t = templates.find((x) => x.trigger === trigger);
      return { trigger, enabled: s?.enabled ?? false, serviceIds: s?.serviceIds ?? [], message: t ? (t.enabled ? "ON" : "OFF") : "NONE" };
    }),
    services: services.map((s) => ({ id: s.id, title: readLocalized(s.title).fr ?? "", category: s.category, active: s.active, stayAdjustment: s.stayAdjustment })),
    homes,
    prepMinutes: org.upsellPrepMinutes,
  };
}

export async function saveUpsellSettings(actor: Authorized, input: UpsellSettingsInput): Promise<void> {
  const organizationId = actor.organizationId;
  const ids = [...new Set(input.moments.flatMap((m) => m.serviceIds))];
  await db.$transaction(async (tx) => {
    const known = ids.length ? await tx.service.findMany({ where: { organizationId, id: { in: ids } }, select: { id: true } }) : [];
    if (known.length !== ids.length) throw new AppError(422, "INVALID_SERVICE", "Un des services choisis n'existe pas (ou plus) dans votre catalogue.");
    const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { upsellPrepMinutes: true } });
    for (const m of input.moments) {
      await tx.upsellSetting.upsert({
        where: { organizationId_trigger: { organizationId, trigger: m.trigger } },
        create: { organizationId, trigger: m.trigger, enabled: m.enabled, serviceIds: m.serviceIds },
        update: { enabled: m.enabled, serviceIds: m.serviceIds },
      });
    }
    if (org.upsellPrepMinutes !== input.prepMinutes) await tx.organization.update({ where: { id: organizationId }, data: { upsellPrepMinutes: input.prepMinutes } });
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "upsell.settings_updated",
      targetType: "organization",
      targetId: organizationId,
      details: { moments: input.moments.map((m) => ({ trigger: m.trigger, enabled: m.enabled, serviceIds: m.serviceIds })), prepMinutes: { from: org.upsellPrepMinutes, to: input.prepMinutes } },
    });
  });
}

/** The homes whose stays get proposals: every home of the organization in `enabledIds`, the others opted out. */
export async function saveUpsellHomes(actor: Authorized, enabledIds: readonly string[]): Promise<{ changed: number }> {
  const organizationId = actor.organizationId;
  return db.$transaction(async (tx) => {
    const homes = await tx.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, upsellEnabled: true } });
    if (enabledIds.some((id) => !homes.some((h) => h.id === id))) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    let changed = 0;
    for (const h of homes) {
      const want = enabledIds.includes(h.id);
      if (want === h.upsellEnabled) continue;
      await tx.listing.update({ where: { id: h.id }, data: { upsellEnabled: want } });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "listing.upsell_updated", targetType: "listing", targetId: h.id, details: { enabled: want } });
      changed++;
    }
    return { changed };
  });
}

/** Conversion of the proposals made in the last `days` days (all of them when null). */
export async function upsellConversion(organizationId: string, days: number | null, now = new Date()): Promise<UpsellStats> {
  const since = days === null ? null : new Date(now.getTime() - days * 86_400_000);
  const offers = await db.upsellOffer.findMany({
    where: { organizationId, ...(since && { createdAt: { gte: since } }) },
    select: { trigger: true, sentAt: true, requests: { select: { status: true, upsellVia: true, saleTotalCents: true, marginCents: true } } },
    take: 20_000,
  });
  return upsellStats(
    offers
      .filter((o) => isUpsellTrigger(o.trigger))
      .map((o) => ({
        trigger: o.trigger as UpsellTrigger,
        sent: !!o.sentAt,
        requests: o.requests.filter((r) => r.upsellVia).map((r) => ({ status: r.status, via: r.upsellVia!, saleTotalCents: r.saleTotalCents, marginCents: r.marginCents })),
      })),
  );
}
