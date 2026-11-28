import "server-only";
import { parseTaskSuggestion, parseTranslation, taskSuggestionMessages, translationMessages, type TicketSuggestion } from "@/lib/ai/prompts";
import type { KnownSecrets } from "@/lib/ai/redact";
import { decryptBody, decryptGuest, ignoreDecryptError } from "../messaging/crypto";
import { db } from "../db";
import { AppError } from "../errors";
import type { Authorized } from "../authz";
import { homeSecrets, mergeSecrets } from "./known";
import { askAi } from "./run";
import type { NewTicketInput } from "@/lib/admin/ticket-form";
import { recordAudit } from "../audit";
import { createTicket } from "../operations/tickets";

/**
 * Lot 13b and 13e, from the Messagerie (associés):
 * - translation of a message by the AI (an option next to the translation typed by hand, Lot 8): the text goes out
 *   redacted (the guest's name, phone, e-mail, the home's address, codes and Wi-Fi password, and whatever looks like
 *   one), the values are put back in the translation, which is stored encrypted with the message like a typed one;
 * - a suggested breakdown ticket from a guest's message (« la climatisation ne marche pas » → panne, climatisation):
 *   only a suggestion, shown in a form the associé checks and submits — never created automatically.
 */

const messageNotFound = () => new AppError(404, "NOT_FOUND", "Message introuvable.");

async function messageForAi(actor: Authorized, messageId: string) {
  const { organizationId } = actor;
  const m = await db.message.findFirst({
    where: { id: messageId, organizationId },
    select: {
      id: true,
      bodyEnc: true,
      language: true,
      direction: true,
      channel: true,
      conversationId: true,
      conversation: { select: { guestEnc: true, listingId: true, booking: { select: { id: true, listingId: true, guestName: true, guestEmail: true, guestPhone: true, guest: { select: { name: true, email: true, phone: true } } } } } },
    },
  });
  if (!m) throw messageNotFound();
  let text: string;
  try {
    text = decryptBody(m.bodyEnc, { organizationId, messageId: m.id }).text;
  } catch (e) {
    ignoreDecryptError(e);
    throw new AppError(422, "UNREADABLE", "Message illisible : clé de chiffrement inconnue.");
  }
  let guest = { name: null as string | null, phone: null as string | null, email: null as string | null };
  try {
    guest = decryptGuest(m.conversation.guestEnc, { organizationId, conversationId: m.conversationId });
  } catch (e) {
    ignoreDecryptError(e);
  }
  const b = m.conversation.booking;
  const listingId = m.conversation.listingId ?? b?.listingId ?? null;
  const people: KnownSecrets = {
    names: [guest.name, b?.guestName, b?.guest?.name],
    phones: [guest.phone, b?.guestPhone, b?.guest?.phone],
    emails: [guest.email, b?.guestEmail, b?.guest?.email],
  };
  const known = mergeSecrets(people, await homeSecrets(organizationId, listingId));
  return { m, text, listingId, bookingId: b?.id ?? null, known };
}

/** The AI's translation of a message, values restored (the caller stores it). */
export async function aiTranslateMessage(actor: Authorized, messageId: string, to: string): Promise<string> {
  const { m, text, known } = await messageForAi(actor, messageId);
  const { value } = await askAi({
    organizationId: actor.organizationId,
    actorId: actor.user.id,
    kind: "MESSAGE_TRANSLATION",
    target: { type: "message", id: m.id },
    known,
    build: (r) => ({ maxTokens: 2500, temperature: 0.2, messages: translationMessages({ text: r.redact(text), to, from: m.language }) }),
    parse: (answer, r) => parseTranslation(r.restore(answer)),
  });
  return value;
}

/** A suggested ticket from a guest's message; `problem: false` when the AI sees none. Nothing is created here. */
export async function suggestTicketFromMessage(actor: Authorized, messageId: string): Promise<TicketSuggestion> {
  const { m, text, listingId, known } = await messageForAi(actor, messageId);
  if (m.direction !== "IN" || m.channel === "NOTE") throw new AppError(422, "NOT_GUEST_MESSAGE", "Seuls les messages des voyageurs peuvent devenir une panne.");
  const { value } = await askAi({
    organizationId: actor.organizationId,
    actorId: actor.user.id,
    kind: "MESSAGE_TO_TASK",
    target: { type: "message", id: m.id },
    known,
    build: (r) => ({ json: true, maxTokens: 500, temperature: 0, messages: taskSuggestionMessages(r.redact(text)) }),
    // The ticket is internal: the values (a phone to call back…) are put back for the team.
    parse: (answer, r) => {
      const s = parseTaskSuggestion(answer);
      return { ...s, title: r.restore(s.title), description: r.restore(s.description) };
    },
  });
  return { ...value, listingId, messageId: m.id };
}

/** « Créer la panne » after the associé checked (and maybe changed) the suggestion: an ordinary ticket, audited as from a message. */
export async function createTicketFromMessage(actor: Authorized, messageId: string, input: NewTicketInput): Promise<{ id: string }> {
  const m = await db.message.findFirst({ where: { id: messageId, organizationId: actor.organizationId, direction: "IN" }, select: { id: true, conversationId: true } });
  if (!m) throw messageNotFound();
  const t = await createTicket(actor, { ...input, taskId: null });
  await db.$transaction((tx) =>
    recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "ai.ticket_from_message", targetType: "ticket", targetId: t.id, details: { messageId: m.id, conversationId: m.conversationId, category: input.category, priority: input.priority } }),
  );
  return t;
}
