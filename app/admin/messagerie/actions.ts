"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { MESSAGING_PATH } from "@/lib/admin/sections";
import type { ManualRoute } from "@/lib/channels/messaging/types";
import type { AutoMessageTrigger, ConversationStatus } from "@/lib/generated/prisma/enums";
import { formValues } from "@/lib/guide/form";
import { parseNote, parseReply, parseTemplateForm, type FieldErrors } from "@/lib/messaging/form";
import { TRIGGERS } from "@/lib/messaging/labels";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { prepareAutoMessage, skipAutoMessage } from "@/lib/server/messaging/auto";
import { addNote, assignConversation, MANUAL_ROUTES, markRead, markSent, openBookingConversation, sendReply, setConversationStatus, setTranslation, translateMessage } from "@/lib/server/messaging/inbox";
import { createDefaultTemplates, deleteTemplate, saveTemplate, setListingAutoMessages } from "@/lib/server/messaging/templates";
import { ID_RE } from "@/lib/server/schemas";
import { isTranslationLanguage } from "@/lib/translation";
import { parseNewTicketForm, ticketFormValues } from "@/lib/admin/ticket-form";
import type { TicketSuggestion } from "@/lib/ai/prompts";
import { createTicketFromMessage, suggestTicketFromMessage } from "@/lib/server/ai/messages";

/**
 * Messagerie (Lot 8), associés only: every action checks the session, the role and double authentification again
 * (requireAdminAction(MESSAGING_PATH)) and only touches the caller's organization; another organization's conversation,
 * message, template or home is « introuvable » (lib/server/messaging/, which also writes the audit trail — never a text).
 */

export interface MessagingState {
  error?: string;
  message?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
  /** After « Envoyer »: the new message (its manual links are on the page) and whether a provider sent it. */
  sentId?: string;
  delivered?: boolean;
  translation?: string | null;
}

const valid = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

export async function sendReplyAction(conversationId: string, _prev: MessagingState, form: FormData): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(conversationId)) return { error: "Conversation introuvable." };
  const values = formValues(form);
  const parsed = parseReply(values);
  if (!parsed.ok) return { error: "Corrigez les champs signalés.", fieldErrors: parsed.fieldErrors, values };
  let r;
  try {
    r = await sendReply(a, conversationId, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return r.status === "SENT"
    ? { message: "Message envoyé.", sentId: r.messageId, delivered: true }
    : r.status === "FAILED"
      ? { error: "Le fournisseur a refusé le message : envoyez-le à la main depuis « À envoyer ».", sentId: r.messageId }
      : { message: "Message enregistré : envoyez-le avec le bouton ci-dessous, puis « Marquer envoyé ».", sentId: r.messageId, delivered: false };
}

export async function addNoteAction(conversationId: string, _prev: MessagingState, form: FormData): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(conversationId)) return { error: "Conversation introuvable." };
  const parsed = parseNote(String(form.get("note") ?? ""));
  if (!parsed.ok) return { error: parsed.error };
  try {
    await addNote(a, conversationId, parsed.text);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: "Note interne ajoutée." };
}

export async function markSentAction(messageId: string, route: string): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(messageId)) return { error: "Message introuvable." };
  if (!(MANUAL_ROUTES as readonly string[]).includes(route)) return { error: "Choisissez comment le message est parti." };
  try {
    await markSent(a, messageId, route as ManualRoute);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: "Message marqué comme envoyé." };
}

const STATUSES: readonly ConversationStatus[] = ["OPEN", "PENDING", "CLOSED"];

export async function setConversationStatusAction(conversationId: string, status: string): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(conversationId)) return { error: "Conversation introuvable." };
  if (!(STATUSES as readonly string[]).includes(status)) return { error: "Statut inconnu." };
  try {
    await setConversationStatus(a, conversationId, status as ConversationStatus);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: status === "CLOSED" ? "Conversation fermée." : status === "PENDING" ? "Conversation mise en attente." : "Conversation rouverte." };
}

export async function assignConversationAction(conversationId: string, _prev: MessagingState, form: FormData): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(conversationId)) return { error: "Conversation introuvable." };
  const raw = String(form.get("assigneeId") ?? "");
  if (raw && !valid(raw)) return { error: "Choisissez un associé de la liste." };
  try {
    await assignConversation(a, conversationId, raw || null);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: raw ? "Conversation attribuée." : "Plus personne n'est chargé de cette conversation." };
}

export async function markReadAction(conversationId: string): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(conversationId)) return { error: "Conversation introuvable." };
  try {
    await markRead(a, conversationId);
  } catch (e) {
    return failure(e);
  }
  return {};
}

export async function translateAction(messageId: string, _prev: MessagingState, form: FormData): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(messageId)) return { error: "Message introuvable." };
  const language = String(form.get("language") ?? "fr");
  const text = String(form.get("translation") ?? "").replace(/\r\n?/g, "\n").trim();
  if (!isTranslationLanguage(language)) return { error: "Langue inconnue." };
  if (text.length > 8000) return { error: "Traduction : 8 000 caractères au maximum." };
  try {
    if (form.get("intent") === "auto") {
      const out = await translateMessage(a, messageId, language);
      if (out === null) return { error: "Aucun service de traduction n'est branché : saisissez la traduction à la main.", translation: null };
      refresh();
      return { message: "Traduction ajoutée.", translation: out };
    }
    await setTranslation(a, messageId, language, text);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: text ? "Traduction enregistrée." : "Traduction retirée." };
}

/** From a booking's page: opens (creating it if needed) the stay's conversation. */
export async function openBookingConversationAction(bookingId: string): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(bookingId)) return { error: "Réservation introuvable." };
  let id: string;
  try {
    id = await openBookingConversation(a, bookingId);
  } catch (e) {
    return failure(e);
  }
  redirect(`/admin/messagerie/${id}`);
}

export async function prepareAutoMessageAction(autoMessageId: string): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(autoMessageId)) return { error: "Message automatique introuvable." };
  let r;
  try {
    r = await prepareAutoMessage(a, autoMessageId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return r.messageId ? { message: "Message préparé : il est dans « À envoyer »." } : { error: `Message non préparé (${r.skipped}).` };
}

export async function skipAutoMessageAction(autoMessageId: string): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(autoMessageId)) return { error: "Message automatique introuvable." };
  try {
    await skipAutoMessage(a, autoMessageId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: "Ce message ne sera pas envoyé." };
}

export async function saveTemplateAction(templateId: string | null, _prev: MessagingState, form: FormData): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (templateId !== null && !valid(templateId)) return { error: "Modèle introuvable." };
  const values = formValues(form);
  const parsed = parseTemplateForm(values);
  if (!parsed.ok) return { error: "Corrigez les champs signalés.", fieldErrors: parsed.fieldErrors, values };
  let saved: { id: string };
  try {
    saved = await saveTemplate(a, templateId, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  if (templateId === null) redirect(`/admin/messagerie/modeles/${saved.id}`);
  refresh();
  return { message: "Modèle enregistré." };
}

export async function deleteTemplateAction(templateId: string): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(templateId)) return { error: "Modèle introuvable." };
  try {
    await deleteTemplate(a, templateId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: "Modèle supprimé." };
}

export async function createDefaultTemplatesAction(): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  const n = await createDefaultTemplates(a);
  refresh();
  return { message: n ? `${n} modèle${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""}.` : "Tous les modèles par défaut existent déjà." };
}

export async function setListingAutoMessagesAction(listingId: string, _prev: MessagingState, form: FormData): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(listingId)) return { error: "Bien introuvable." };
  const off = TRIGGERS.filter((t) => form.get(`on_${t}`) !== "on") as AutoMessageTrigger[];
  try {
    await setListingAutoMessages(a, listingId, form.get("enabled") === "on", off);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: "Réglage du bien enregistré." };
}

/** Lot 13e: the AI's suggested breakdown ticket for a guest's message (nothing is created). */
export async function suggestTicketAction(messageId: string): Promise<{ suggestion?: TicketSuggestion; error?: string }> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(messageId)) return { error: "Message introuvable." };
  try {
    return { suggestion: await suggestTicketFromMessage(a, messageId) };
  } catch (e) {
    return failure(e);
  }
}

/** « Créer la panne »: the suggestion as checked by the associé, one click, never automatic. */
export async function createTicketFromMessageAction(messageId: string, _prev: MessagingState, form: FormData): Promise<MessagingState> {
  const a = await requireAdminAction(MESSAGING_PATH).catch(failure);
  if ("error" in a) return a;
  if (!valid(messageId)) return { error: "Message introuvable." };
  const values = ticketFormValues(form, ["listingId", "title", "description", "category", "priority"]);
  const parsed = parseNewTicketForm(values);
  if (!parsed.ok) return { error: "Corrigez les champs signalés.", fieldErrors: parsed.fieldErrors, values };
  try {
    const t = await createTicketFromMessage(a, messageId, parsed.input);
    refresh();
    return { message: "Panne créée.", sentId: t.id };
  } catch (e) {
    return { ...failure(e), values };
  }
}
