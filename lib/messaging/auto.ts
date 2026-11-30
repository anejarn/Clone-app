import { guestDate } from "../i18n/format";
import { matchLocale } from "../i18n/locales";
import type { Prisma } from "../generated/prisma/client";
import type { BookingSource, MessageChannel, TemplateChannel } from "../generated/prisma/enums";
import { checkinUrl, generateGuideToken, guideUrl, hashGuideToken } from "../guide/token";
import { formatTimeOfDay, stayTimes } from "../operations/schedule";
import { decryptSecret, encryptSecret, SecretDecryptError } from "../secrets/access-codes";
import { proposalBlock } from "../upsell/message";
import { isUpsellTrigger } from "../upsell/moments";
import { stayProposals } from "../upsell/proposals";
import { triggerDeadline, triggerInstant, type StayTiming } from "./schedule";
import { audit, bookingConversation, bookingGuest, appendMessage } from "./store";
import { firstName, readTexts, renderTemplate, type PlaceholderValues } from "./template";

/**
 * Turning a due automatic message into a message (Lot 8), inside the caller's transaction: the worker
 * (lib/server/messaging/auto.ts), « Préparer maintenant » and the seed. The text is rendered now, from the template as
 * it is now, in the guest's language (booking.guestLocale; Spanish and English fall back to French), with the stay's
 * values; the guide link ({lien_guide}, and {lien_enregistrement} its online check-in page) is the stay's link — issued now if the stay has none (never re-issued when an
 * associé revoked it: the placeholder is then reported missing). Access codes never: they are in the guide.
 *
 * The channel (lib/messaging/auto.ts resolveChannel): the template's choice; AUTO = the platform's messaging for a
 * platform booking (Airbnb, Booking.com, Agoda, Trip.com), else WhatsApp when the guest has a phone, else e-mail.
 * The message is QUEUED when `canSend(channel)` (a provider will deliver it), else MANUAL (« À envoyer »).
 *
 * Lot 9b, « ventes au bon moment »: when the organization proposes services at this moment (lib/upsell/proposals.ts:
 * the moment's setting, the home not opted out, early check-in / late check-out only if the cleaning schedule allows
 * it), a proposal block is added at the end of the text (lib/upsell/message.ts: each service, its sale price and a link
 * to the guide with it preselected) and the proposal is recorded (upsell_offers, with the message) to measure what it
 * brings in (lib/upsell/stats.ts).
 */

type Tx = Prisma.TransactionClient;

const PLATFORM_CHANNEL: Partial<Record<BookingSource, MessageChannel>> = { AIRBNB: "AIRBNB", BOOKING: "BOOKING", AGODA: "AGODA", TRIPCOM: "TRIPCOM" };

export function resolveChannel(pref: TemplateChannel, source: BookingSource, contact: { phone: string | null; email: string | null }): MessageChannel {
  const platform = PLATFORM_CHANNEL[source];
  if (pref === "WHATSAPP") return "WHATSAPP";
  if (pref === "EMAIL") return "EMAIL";
  if (platform) return platform;
  if (contact.phone) return "WHATSAPP";
  if (contact.email) return "EMAIL";
  return "WHATSAPP";
}

/** The public origin of links in messages (the worker has no request): BETTER_AUTH_URL. */
export function publicOriginFromEnv(env: Record<string, string | undefined> = process.env): string {
  return (env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

/** The stay's guide link: decrypted, or issued now when the stay has none; null when it was revoked or unreadable. */
export async function stayGuideLink(tx: Tx, organizationId: string, bookingId: string, locale: string | null): Promise<string | null> {
  const token = await stayGuideToken(tx, organizationId, bookingId);
  return token ? guideUrl(publicOriginFromEnv(), token, locale) : null;
}

/** The stay's guide token (same rules as stayGuideLink). */
async function stayGuideToken(tx: Tx, organizationId: string, bookingId: string): Promise<string | null> {
  const ctx = { organizationId, bookingId, purpose: "guide-token" as const };
  const link = await tx.guideLink.findUnique({ where: { bookingId }, select: { tokenEnc: true, revokedAt: true } });
  let token: string;
  if (link) {
    if (link.revokedAt) return null;
    try {
      token = decryptSecret(link.tokenEnc, ctx);
    } catch (e) {
      if (e instanceof SecretDecryptError) return null;
      throw e;
    }
  } else {
    token = generateGuideToken();
    await tx.guideLink.create({ data: { bookingId, organizationId, tokenHash: hashGuideToken(token), tokenEnc: encryptSecret(token, ctx), createdById: null } });
    await audit(tx, { organizationId, actorId: null, action: "guide.link_issued", targetType: "booking", targetId: bookingId, details: { regenerated: false, automatic: true } });
  }
  return token;
}

/** The values of a stay's placeholders. */
export async function stayValues(
  tx: Tx,
  bookingId: string,
  opts: { withGuideLink?: boolean } = {},
): Promise<{ values: PlaceholderValues; locale: string | null; contact: { name: string | null; phone: string | null; email: string | null }; guideToken: string | null }> {
  const b = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      organizationId: true,
      checkIn: true,
      checkOut: true,
      source: true,
      organization: { select: { name: true, checkInMinutes: true, checkOutMinutes: true, conciergePhone: true, conciergeWhatsapp: true } },
      listing: { select: { title: true, checkInMinutes: true, checkOutMinutes: true, guide: { select: { wifiName: true } } } },
    },
  });
  const g = await bookingGuest(tx, bookingId);
  const times = stayTimes(b.organization, b.listing);
  const nights = Math.round((b.checkOut.getTime() - b.checkIn.getTime()) / 86_400_000);
  const token = opts.withGuideLink === false || b.source === "OWNER" ? null : await stayGuideToken(tx, b.organizationId, bookingId);
  const origin = publicOriginFromEnv();
  return {
    locale: g.locale,
    contact: { name: g.name, phone: g.phone, email: g.email },
    guideToken: token,
    values: {
      prenom: firstName(g.name),
      nom: g.name,
      logement: b.listing.title,
      // In the guest's language's date format (« 24/11/2026 », "24.11.2026").
      date_arrivee: guestDate(b.checkIn, matchLocale(g.locale) ?? "fr"),
      date_depart: guestDate(b.checkOut, matchLocale(g.locale) ?? "fr"),
      heure_arrivee: formatTimeOfDay(times.checkInMinutes),
      heure_depart: formatTimeOfDay(times.checkOutMinutes),
      nuits: nights,
      lien_guide: token ? guideUrl(origin, token, g.locale) : null,
      // Lot 9a: the online check-in, a page of the same guide link.
      lien_enregistrement: token ? checkinUrl(origin, token, g.locale) : null,
      // Lot 9b: the review form of the guide, open after the departure.
      lien_avis: token ? `${guideUrl(origin, token, g.locale)}#avis` : null,
      wifi: b.listing.guide?.wifiName ?? null,
      conciergerie: b.organization.conciergePhone ?? b.organization.conciergeWhatsapp ?? null,
      organisation: b.organization.name,
    },
  };
}

export type MaterializeOutcome =
  | { kind: "CREATED"; messageId: string; channel: MessageChannel; queued: boolean }
  | { kind: "SKIPPED"; reason: string }
  | { kind: "GONE" };

/**
 * Makes the message of an automatic message now: claims the row (SCHEDULED → CREATED, so two workers never make it
 * twice), checks the stay and the template still want it (else SKIPPED / CANCELLED) and that it isn't past its
 * deadline (`force`: « Préparer maintenant » ahead of time, deadline still checked), renders and appends it to the
 * stay's conversation.
 */
export async function materializeAutoMessage(tx: Tx, autoMessageId: string, opts: { now?: Date; canSend: (c: MessageChannel) => boolean; actorId?: string | null; force?: boolean }): Promise<MaterializeOutcome> {
  const now = opts.now ?? new Date();
  const row = await tx.autoMessage.findUnique({ where: { id: autoMessageId }, select: { id: true, organizationId: true, bookingId: true, trigger: true, status: true, scheduledAt: true } });
  if (!row || row.status !== "SCHEDULED" || (!opts.force && row.scheduledAt > now)) return { kind: "GONE" };
  const claimed = await tx.autoMessage.updateMany({ where: { id: row.id, status: "SCHEDULED" }, data: { status: "CREATED" } });
  if (claimed.count !== 1) return { kind: "GONE" };
  const skip = async (reason: string): Promise<MaterializeOutcome> => {
    await tx.autoMessage.update({ where: { id: row.id }, data: { status: "SKIPPED", skippedReason: reason } });
    return { kind: "SKIPPED", reason };
  };
  const b = await tx.booking.findUniqueOrThrow({
    where: { id: row.bookingId },
    select: {
      status: true,
      source: true,
      checkIn: true,
      checkOut: true,
      createdAt: true,
      organization: { select: { checkInMinutes: true, checkOutMinutes: true } },
      listing: { select: { checkInMinutes: true, checkOutMinutes: true, autoMessagesEnabled: true, autoMessagesOff: true, place: { select: { timezone: true } } } },
    },
  });
  if (b.status !== "CONFIRMED" || b.source === "OWNER") {
    await tx.autoMessage.update({ where: { id: row.id }, data: { status: "CANCELLED" } });
    return { kind: "SKIPPED", reason: "CANCELLED" };
  }
  const t = await tx.messageTemplate.findUnique({ where: { organizationId_trigger: { organizationId: row.organizationId, trigger: row.trigger } } });
  if (!t) return skip("NO_TEMPLATE");
  if (!t.enabled || !b.listing.autoMessagesEnabled || b.listing.autoMessagesOff.includes(row.trigger)) return skip("DISABLED");
  const timing: StayTiming = { checkIn: b.checkIn, checkOut: b.checkOut, bookedAt: b.createdAt, ...stayTimes(b.organization, b.listing), timeZone: b.listing.place.timezone };
  const at = triggerInstant({ trigger: row.trigger, sendAtMinutes: t.sendAtMinutes }, timing) ?? row.scheduledAt;
  if (now >= triggerDeadline(row.trigger, timing, at)) return skip("LATE");

  const { values, locale, contact, guideToken } = await stayValues(tx, row.bookingId);
  const r = renderTemplate({ bodies: readTexts(t.bodies), subjects: readTexts(t.subjects) }, locale, values);
  // Lot 9b: the moment's service proposals, at the end of the message (never without the guide link they point to).
  const upsellTrigger = isUpsellTrigger(row.trigger) ? row.trigger : null;
  const proposals = guideToken && upsellTrigger ? (await stayProposals(tx, row.bookingId, upsellTrigger, { now, locale: r.locale })).services : [];
  const text = guideToken && upsellTrigger && proposals.length ? `${r.text}\n\n${proposalBlock(proposals, { locale: r.locale, origin: publicOriginFromEnv(), token: guideToken, trigger: upsellTrigger })}` : r.text;
  const channel = resolveChannel(t.channel, b.source, contact);
  const conv = await bookingConversation(tx, row.organizationId, row.bookingId, { actorId: opts.actorId ?? null });
  const queued = opts.canSend(channel);
  const m = await appendMessage(tx, {
    organizationId: row.organizationId,
    conversationId: conv.id,
    direction: "OUT",
    channel,
    text,
    subject: r.subject,
    language: r.locale,
    externalId: `auto:${row.id}`,
    deliveryStatus: queued ? "QUEUED" : "MANUAL",
    authorId: null,
    createdAt: now,
  });
  await tx.autoMessage.update({ where: { id: row.id }, data: { messageId: m.id, missing: r.missing } });
  if (proposals.length) {
    const serviceIds = proposals.map((p) => p.id);
    await tx.upsellOffer.upsert({
      where: { bookingId_trigger: { bookingId: row.bookingId, trigger: row.trigger } },
      create: { organizationId: row.organizationId, bookingId: row.bookingId, trigger: row.trigger, serviceIds, messageId: m.id, sentAt: now },
      update: { serviceIds, messageId: m.id, sentAt: now },
    });
  }
  await audit(tx, {
    organizationId: row.organizationId,
    actorId: opts.actorId ?? null,
    action: opts.force ? "auto_message.prepared" : "auto_message.created",
    targetType: "auto_message",
    targetId: row.id,
    details: { bookingId: row.bookingId, trigger: row.trigger, channel, delivery: queued ? "QUEUED" : "MANUAL", language: r.locale, missing: r.missing, scheduledAt: row.scheduledAt.toISOString(), proposals: proposals.map((p) => p.id) },
  });
  return { kind: "CREATED", messageId: m.id, channel, queued };
}
