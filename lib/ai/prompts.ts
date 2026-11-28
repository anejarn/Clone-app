import { AI_LANGUAGE_PROMPT } from "./languages";
import { PLACEHOLDER_INSTRUCTION } from "./redact";
import { AiError, type ChatMessage } from "./types";

/**
 * The prompts of the Lot 13 features and the checks on what comes back. The callers pass texts already redacted
 * (lib/ai/redact.ts). Pure: unit-tested. The AI proposes; a person validates whatever touches money or reputation.
 */

const lang = (code: string | null | undefined) => AI_LANGUAGE_PROMPT[code ?? ""] ?? "French";

/** The first JSON object of a model's answer (some wrap it in ``` or a sentence). */
export function parseJsonObject(text: string): Record<string, unknown> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new AiError("BAD_OUTPUT", "Réponse de l'IA illisible.");
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // below
  }
  throw new AiError("BAD_OUTPUT", "Réponse de l'IA illisible.");
}

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max).trimEnd() : s);
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "");

// ── a. Listing texts ──────────────────────────────────────────────────────────────────────────────────────────

export interface ListingFacts {
  title: string;
  description: string;
  propertyType: string | null;
  neighbourhood: string;
  city: string;
  maxGuests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  amenities: string[];
}

export const LISTING_TITLE_MAX = 120;
export const LISTING_DESCRIPTION_MAX = 5000;

/**
 * « write »: a new title and description in `locale` from the fiche's facts (and the team's instructions);
 * « translate »: the fiche's French text in `locale`. Never the exact address (the public site shows the neighbourhood
 * only), nor the owner, nor any code.
 */
export function listingTextMessages(input: { mode: "write" | "translate"; locale: string; facts: ListingFacts; instructions: string; brand: string }): ChatMessage[] {
  const f = input.facts;
  const system = [
    `You write short-term rental listings for ${input.brand}, a high-end property manager and concierge in ${f.city}, Morocco.`,
    "Tone: warm, precise, premium, honest. Never invent an amenity, a view, a distance or a service that is not in the facts. No emojis, no ALL CAPS, no exclamation marks in the title.",
    "Never mention any other rental platform or brand. Never write an exact street address, a phone number, an e-mail or an access code.",
    PLACEHOLDER_INSTRUCTION,
    `Answer with a JSON object only: {"title": string (at most ${LISTING_TITLE_MAX} characters), "description": string (plain text, short paragraphs, at most 1500 characters)}.`,
  ].join("\n");
  const facts = [
    `Current title: ${f.title}`,
    `Current description: ${f.description}`,
    `Type: ${f.propertyType ?? "home"}; neighbourhood: ${f.neighbourhood}, ${f.city}`,
    `Guests: ${f.maxGuests}; bedrooms: ${f.bedrooms}; beds: ${f.beds}; bathrooms: ${f.bathrooms}`,
    `Amenities: ${f.amenities.join(", ") || "not listed"}`,
  ].join("\n");
  const task =
    input.mode === "translate"
      ? `Translate the current title and description into ${lang(input.locale)}. Keep the meaning and the facts; adapt the wording naturally for native readers. Target language: ${input.locale}.`
      : `Write a new title and description in ${lang(input.locale)} from the facts below. Target language: ${input.locale}.`;
  const instructions = input.instructions ? `\nInstructions from the team: ${input.instructions}` : "";
  return [
    { role: "system", content: system },
    { role: "user", content: `${task}${instructions}\n\n${facts}` },
  ];
}

export function parseListingText(answer: string): { title: string; description: string } {
  const o = parseJsonObject(answer);
  const title = clip(text(o.title).replace(/\s+/g, " "), LISTING_TITLE_MAX);
  const description = clip(text(o.description), LISTING_DESCRIPTION_MAX);
  if (title.length < 3 || !description) throw new AiError("BAD_OUTPUT", "L'IA n'a pas proposé de titre et de description.");
  return { title, description };
}

// ── b. Translation of a message ───────────────────────────────────────────────────────────────────────────────

export function translationMessages(input: { text: string; to: string; from?: string | null }): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        `You translate messages between guests and the team of a property manager in Marrakech. Translate the user's message into ${lang(input.to)}${input.from ? ` (it is probably in ${lang(input.from)})` : ""}.`,
        "Output only the translation: no quotes, no notes, no explanation. Keep line breaks, numbers, dates and times as they are.",
        PLACEHOLDER_INSTRUCTION,
      ].join("\n"),
    },
    { role: "user", content: input.text },
  ];
}

export const TRANSLATION_MAX = 8000;

export function parseTranslation(answer: string): string {
  const t = text(answer).replace(/^["«“]|["»”]$/g, "").trim();
  if (!t) throw new AiError("BAD_OUTPUT", "L'IA n'a pas proposé de traduction.");
  return clip(t, TRANSLATION_MAX);
}

// ── c. Reply to a review ──────────────────────────────────────────────────────────────────────────────────────

export const REVIEW_REPLY_MAX = 2000;

export function reviewReplyMessages(input: { rating: number; body: string; locale: string; listingTitle: string; brand: string }): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        `You draft public replies to guests' reviews for ${input.brand}, a high-end property manager in Marrakech. The team will read, edit and validate your draft before publishing it.`,
        `Write in ${lang(input.locale)}. 2 to 5 sentences, courteous, specific to what the guest wrote, never defensive. Thank the guest. For a low rating, acknowledge the issue, say what is being done without promising refunds, discounts or anything with a cost, and invite them to contact the team.`,
        "Never invent facts, never mention another platform, never give a phone number, e-mail or address. Sign with the brand name only.",
        PLACEHOLDER_INSTRUCTION,
        "Output only the reply text.",
      ].join("\n"),
    },
    { role: "user", content: `Home: ${input.listingTitle}\nRating: ${input.rating}/5\nReview: ${input.body || "(rating without a comment)"}` },
  ];
}

export function parseReviewReply(answer: string): string {
  const t = text(answer);
  if (!t) throw new AiError("BAD_OUTPUT", "L'IA n'a pas proposé de réponse.");
  return clip(t, REVIEW_REPLY_MAX);
}

// ── d. Daily summary ──────────────────────────────────────────────────────────────────────────────────────────

/** What the worker sends for the summary: counts and homes' names only, never a guest. */
export interface DailyFacts {
  date: string;
  homes: number;
  occupiedTonight: number;
  arrivals: { home: string; guests: number; source: string }[];
  departures: { home: string; source: string }[];
  tasks: { total: number; unassigned: number; byType: Record<string, number> };
  tickets: { open: number; urgent: number; urgentTitles: string[] };
  alerts: { licensesExpiring: number; licensesPending: number; syncConflicts: number; staleFeeds: number; undeclaredArrivals: number; messagesToSend: number; lateCleanings: number; serviceRequestsToHandle: number };
  figures: { bookingsCreatedYesterday: number; bookedYesterdayCents: number; revenueTonightCents: number; reviewsToAnswer: number };
}

export const SUMMARY_MAX = 3000;

export function dailySummaryMessages(facts: DailyFacts, brand: string): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        `You write the morning summary of ${brand}'s associés (a property manager in Marrakech), in French, from the JSON figures given.`,
        "Plain text, at most 12 short lines: first the day in one sentence, then « Arrivées », « Départs », « Problèmes », « Alertes », « Chiffres ». Amounts are in centimes of dirham in the data: write them in MAD (divide by 100). Dates as JJ/MM/AAAA.",
        "Only use the figures given; if a list is empty say so briefly. No greeting, no advice you can't base on the figures.",
      ].join("\n"),
    },
    { role: "user", content: JSON.stringify(facts) },
  ];
}

export function parseSummary(answer: string): string {
  const t = text(answer);
  if (!t) throw new AiError("BAD_OUTPUT", "L'IA n'a pas proposé de résumé.");
  return clip(t, SUMMARY_MAX);
}

// ── e. Guest message → task ───────────────────────────────────────────────────────────────────────────────────

export const TICKET_CATEGORIES = ["PLUMBING", "ELECTRICITY", "AIR_CONDITIONING", "APPLIANCE", "LOCK", "OTHER"] as const;
export const TICKET_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type SuggestedCategory = (typeof TICKET_CATEGORIES)[number];
export type SuggestedPriority = (typeof TICKET_PRIORITIES)[number];

export interface TaskSuggestion {
  problem: boolean;
  category: SuggestedCategory;
  priority: SuggestedPriority;
  title: string;
  description: string;
}

/** A suggestion shown in the Messagerie, with the conversation's home. */
export interface TicketSuggestion extends TaskSuggestion {
  listingId: string | null;
  messageId: string;
}

export function taskSuggestionMessages(message: string): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        "You read a guest's message to a property manager in Marrakech and say whether it reports a breakdown or a problem in the home that the field team must fix.",
        `Answer with a JSON object only: {"problem": boolean, "category": one of ${TICKET_CATEGORIES.join(", ")}, "priority": one of ${TICKET_PRIORITIES.join(", ")}, "title": short title in French (at most 80 characters), "description": what the team must check, in French (at most 400 characters)}.`,
        "URGENT: safety, water leak, no electricity, guests locked out. HIGH: comfort seriously affected (air conditioning in summer, no hot water). If the message reports no problem, problem is false.",
        PLACEHOLDER_INSTRUCTION,
      ].join("\n"),
    },
    { role: "user", content: message },
  ];
}

export function parseTaskSuggestion(answer: string): TaskSuggestion {
  const o = parseJsonObject(answer);
  const category = (TICKET_CATEGORIES as readonly string[]).includes(String(o.category)) ? (o.category as SuggestedCategory) : "OTHER";
  const priority = (TICKET_PRIORITIES as readonly string[]).includes(String(o.priority)) ? (o.priority as SuggestedPriority) : "NORMAL";
  const title = clip(text(o.title).replace(/\s+/g, " "), 120);
  const description = clip(text(o.description), 4000);
  const problem = o.problem === true || o.problem === "true";
  if (problem && title.length < 3) throw new AiError("BAD_OUTPUT", "L'IA n'a pas proposé de titre.");
  return { problem, category, priority, title: title || "Problème signalé", description };
}
