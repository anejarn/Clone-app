import { GUEST_LOCALES, type GuestLocale } from "../i18n/locales";
import type { AutoMessageTrigger, MessageChannel, TemplateChannel } from "../generated/prisma/enums";
import { parseTimeOfDay } from "../operations/schedule";
import { TRIGGERS } from "./labels";
import { parseTemplate } from "./template";

/** Forms of the Messagerie (Lot 8): templates, replies, notes, translations. Pure: shared by actions and tests. */

export const MESSAGING_LIMITS = { name: 80, body: 4000, subject: 200, message: 8000, note: 4000, translation: 8000 } as const;

export type FieldErrors = Record<string, string>;
export type ParseResult<T> = { ok: true; input: T } | { ok: false; fieldErrors: FieldErrors };

export interface TemplateInput {
  trigger: AutoMessageTrigger | null;
  name: string;
  bodies: Partial<Record<GuestLocale, string>>;
  subjects: Partial<Record<GuestLocale, string>>;
  enabled: boolean;
  sendAtMinutes: number | null;
  channel: TemplateChannel;
}

const TEMPLATE_CHANNELS: readonly TemplateChannel[] = ["AUTO", "WHATSAPP", "EMAIL", "PLATFORM"];
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (s: string | undefined) => (s ?? "").replace(/\r\n?/g, "\n").replace(CONTROL_RE, "").trim();

export function parseTemplateForm(v: Record<string, string>): ParseResult<TemplateInput> {
  const errors: FieldErrors = {};
  const trigger = v.trigger ? (TRIGGERS as readonly string[]).includes(v.trigger) ? (v.trigger as AutoMessageTrigger) : null : null;
  if (v.trigger && !trigger) errors.trigger = "Moment inconnu.";
  const name = clean(v.name);
  if (!name) errors.name = "Donnez un nom au modèle.";
  else if (name.length > MESSAGING_LIMITS.name) errors.name = `Nom : ${MESSAGING_LIMITS.name} caractères au maximum.`;
  const bodies: TemplateInput["bodies"] = {};
  const subjects: TemplateInput["subjects"] = {};
  for (const l of GUEST_LOCALES) {
    const body = clean(v[`body_${l}`]);
    if (body) {
      if (body.length > MESSAGING_LIMITS.body) errors[`body_${l}`] = `Texte (${l}) : ${MESSAGING_LIMITS.body} caractères au maximum.`;
      else {
        const p = parseTemplate(body);
        if (!p.ok) errors[`body_${l}`] = `Texte (${l}) : ${p.error}`;
      }
      bodies[l] = body;
    }
    const subject = clean(v[`subject_${l}`]).replace(/\n/g, " ");
    if (subject) {
      if (subject.length > MESSAGING_LIMITS.subject) errors[`subject_${l}`] = `Objet (${l}) : ${MESSAGING_LIMITS.subject} caractères au maximum.`;
      else {
        const p = parseTemplate(subject);
        if (!p.ok) errors[`subject_${l}`] = `Objet (${l}) : ${p.error}`;
      }
      subjects[l] = subject;
    }
  }
  if (!bodies.fr) errors.body_fr = "Le texte en français est obligatoire (il sert aussi quand une langue manque).";
  let sendAtMinutes: number | null = null;
  if (trigger && trigger !== "BOOKING_CONFIRMED" && v.sendAt) {
    sendAtMinutes = parseTimeOfDay(v.sendAt);
    if (sendAtMinutes === null) errors.sendAt = "Heure d'envoi : au format HH:MM.";
  }
  const channel = (TEMPLATE_CHANNELS as readonly string[]).includes(v.channel ?? "AUTO") ? ((v.channel || "AUTO") as TemplateChannel) : null;
  if (!channel) errors.channel = "Canal inconnu.";
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
  return { ok: true, input: { trigger, name, bodies, subjects, enabled: v.enabled === "on" || v.enabled === "true", sendAtMinutes, channel: channel! } };
}

/** Channels the team writes on from the composer (not received-only, not a note). */
export const REPLY_CHANNELS: readonly MessageChannel[] = ["WHATSAPP", "EMAIL", "AIRBNB", "BOOKING", "AGODA", "TRIPCOM", "SMS"];

export function parseReply(v: Record<string, string>): ParseResult<{ channel: MessageChannel; text: string; subject: string }> {
  const errors: FieldErrors = {};
  const channel = (REPLY_CHANNELS as readonly string[]).includes(v.channel ?? "") ? (v.channel as MessageChannel) : null;
  if (!channel) errors.channel = "Choisissez le canal.";
  const text = clean(v.text);
  if (!text) errors.text = "Écrivez le message.";
  else if (text.length > MESSAGING_LIMITS.message) errors.text = `Message : ${MESSAGING_LIMITS.message} caractères au maximum.`;
  const subject = clean(v.subject).replace(/\n/g, " ").slice(0, MESSAGING_LIMITS.subject);
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
  return { ok: true, input: { channel: channel!, text, subject } };
}

export function parseNote(raw: string): { ok: true; text: string } | { ok: false; error: string } {
  const text = clean(raw);
  if (!text) return { ok: false, error: "Écrivez la note." };
  if (text.length > MESSAGING_LIMITS.note) return { ok: false, error: `Note : ${MESSAGING_LIMITS.note} caractères au maximum.` };
  return { ok: true, text };
}

/** Times typed in a template's form, shown back: 600 → "10:00". */
export const SEND_AT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
