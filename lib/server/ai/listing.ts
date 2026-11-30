import { GUEST_LOCALES, isGuestLocale, type GuestLocale } from "@/lib/i18n/locales";
import { readLocalized, type Localized } from "@/lib/i18n/localized";
import "server-only";
import { isAiLanguage, type AiLanguage } from "@/lib/ai/languages";
import { LISTING_DESCRIPTION_MAX, LISTING_TITLE_MAX, listingTextMessages, parseListingText } from "@/lib/ai/prompts";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { homeSecrets } from "./known";
import { askAi } from "./run";

/**
 * Lot 13a: listing texts written or translated by the AI from Biens → a home → « Textes (IA) ». Each language asked is
 * one request; each answer is a draft (ai_listing_drafts) that an associé reads, edits and accepts or rejects: nothing
 * reaches the public site without a person. Accepted in French, a draft replaces the fiche's title and description;
 * in another language it becomes the home's validated text in that language (the latest accepted one), ready for the
 * site's later languages and to copy to the platforms. Sent: the fiche's public facts (title, description, type,
 * neighbourhood, capacity, amenities) — never the address, the owner or a code (redacted if typed in a text).
 */

const NOT_FOUND = () => new AppError(404, "NOT_FOUND", "Logement introuvable.");
const DRAFT_NOT_FOUND = () => new AppError(404, "NOT_FOUND", "Brouillon introuvable.");
export const INSTRUCTIONS_MAX = 500;
export const MAX_LOCALES_PER_REQUEST = 7;

export async function draftListingTexts(actor: Authorized, listingId: string, input: { mode: "write" | "translate"; locales: string[]; instructions: string }): Promise<{ created: number; failed: number; error?: string }> {
  const { organizationId } = actor;
  const locales = [...new Set(input.locales)].filter(isAiLanguage) as AiLanguage[];
  if (!locales.length || locales.length > MAX_LOCALES_PER_REQUEST) throw new AppError(422, "INVALID_LOCALES", "Choisissez au moins une langue.");
  if (input.instructions.length > INSTRUCTIONS_MAX) throw new AppError(422, "INVALID_INSTRUCTIONS", `Consignes : ${INSTRUCTIONS_MAX} caractères au maximum.`);
  const l = await db.listing.findFirst({
    where: { id: listingId, organizationId, category: "HOME" },
    select: { id: true, title: true, description: true, propertyType: true, city: true, maxGuests: true, bedrooms: true, beds: true, bathrooms: true, place: { select: { name: true } }, amenities: { select: { amenity: { select: { label: true } } } }, organization: { select: { name: true } } },
  });
  if (!l) throw NOT_FOUND();
  const known = await homeSecrets(organizationId, l.id);
  let created = 0;
  let failed = 0;
  let error: string | undefined;
  for (const locale of locales) {
    try {
      const { value, usageId } = await askAi({
        organizationId,
        actorId: actor.user.id,
        kind: "LISTING_TEXT",
        target: { type: "listing", id: l.id },
        known,
        build: (r) => ({
          json: true,
          maxTokens: 1500,
          temperature: 0.7,
          messages: listingTextMessages({
            mode: input.mode,
            locale,
            brand: l.organization.name,
            instructions: r.redact(input.instructions.trim()),
            facts: {
              title: r.redact(l.title),
              description: r.redact(l.description),
              propertyType: l.propertyType,
              neighbourhood: l.place.name,
              city: l.city,
              maxGuests: l.maxGuests,
              bedrooms: l.bedrooms,
              beds: l.beds,
              bathrooms: l.bathrooms,
              amenities: l.amenities.map((a) => a.amenity.label),
            },
          }),
        }),
        // A placeholder put back would publish a private value: the team sees them and removes them on review.
        parse: (answer) => parseListingText(answer),
      });
      await db.$transaction(async (tx) => {
        const d = await tx.aiListingDraft.create({ data: { organizationId, listingId: l.id, locale, title: value.title, description: value.description, usageId, createdById: actor.user.id }, select: { id: true } });
        await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "ai.listing_draft_created", targetType: "listing", targetId: l.id, details: { draftId: d.id, locale, mode: input.mode } });
      });
      created++;
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      failed++;
      error ??= e.message;
      // Not configured, off or over the quota: the next languages would fail the same way.
      if (e.code !== "AI_ERROR") break;
    }
  }
  if (!created && error) throw new AppError(409, "AI_FAILED", error);
  return { created, failed, error };
}

export async function listingDrafts(actor: Authorized, listingId: string) {
  const rows = await db.aiListingDraft.findMany({
    where: { organizationId: actor.organizationId, listingId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 60,
    select: { id: true, locale: true, title: true, description: true, status: true, createdAt: true, reviewedAt: true },
  });
  const pending = rows.filter((r) => r.status === "PENDING");
  // The validated text of each language: its latest accepted draft.
  const validated = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (r.status === "ACCEPTED" && !validated.has(r.locale)) validated.set(r.locale, r);
  return { pending, validated: [...validated.values()] };
}

export async function acceptListingDraft(actor: Authorized, draftId: string, edited: { title: string; description: string }): Promise<{ locale: string; listingId: string }> {
  const { organizationId } = actor;
  const title = edited.title.replace(/\s+/g, " ").trim();
  const description = edited.description.replace(/\r\n?/g, "\n").trim();
  if (title.length < 3 || title.length > LISTING_TITLE_MAX) throw new AppError(422, "INVALID_TITLE", `Titre : 3 à ${LISTING_TITLE_MAX} caractères.`);
  if (!description || description.length > LISTING_DESCRIPTION_MAX) throw new AppError(422, "INVALID_DESCRIPTION", `Description : 1 à ${LISTING_DESCRIPTION_MAX} caractères.`);
  if (/\[(?:NOM|ADRESSE|CODE|WIFI|TEL|EMAIL|DOC|LIEN|NUMERO)_\d+\]/.test(`${title} ${description}`)) {
    throw new AppError(422, "PLACEHOLDER_LEFT", "Le texte contient encore un marqueur [..._1] : remplacez-le ou retirez-le avant d'accepter.");
  }
  return db.$transaction(async (tx) => {
    const d = await tx.aiListingDraft.findFirst({ where: { id: draftId, organizationId, status: "PENDING" }, select: { id: true, listingId: true, locale: true, title: true, description: true } });
    if (!d) throw DRAFT_NOT_FOUND();
    await tx.aiListingDraft.update({ where: { id: d.id }, data: { status: "ACCEPTED", title, description, reviewedById: actor.user.id, reviewedAt: new Date() } });
    if (d.locale === "fr") await tx.listing.update({ where: { id: d.listingId }, data: { title, description } });
    else if (isGuestLocale(d.locale)) {
      // A guest language: the validated text is what the public site shows in that language (lib/i18n/localized.ts).
      const l = await tx.listing.findFirst({ where: { id: d.listingId, organizationId }, select: { titleTranslations: true, descriptionTranslations: true } });
      await tx.listing.update({
        where: { id: d.listingId },
        data: { titleTranslations: { ...readLocalized(l?.titleTranslations), [d.locale]: title }, descriptionTranslations: { ...readLocalized(l?.descriptionTranslations), [d.locale]: description } },
      });
    }
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "ai.listing_draft_accepted",
      targetType: "listing",
      targetId: d.listingId,
      details: { draftId: d.id, locale: d.locale, edited: title !== d.title || description !== d.description, fiche: d.locale === "fr" },
    });
    return { locale: d.locale, listingId: d.listingId };
  });
}

export async function rejectListingDraft(actor: Authorized, draftId: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const d = await tx.aiListingDraft.findFirst({ where: { id: draftId, organizationId, status: "PENDING" }, select: { id: true, listingId: true, locale: true } });
    if (!d) throw DRAFT_NOT_FOUND();
    await tx.aiListingDraft.update({ where: { id: d.id }, data: { status: "REJECTED", reviewedById: actor.user.id, reviewedAt: new Date() } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "ai.listing_draft_rejected", targetType: "listing", targetId: d.listingId, details: { draftId: d.id, locale: d.locale } });
  });
}

export type ListingTranslations = Partial<Record<Exclude<GuestLocale, "fr">, { title: string; description: string }>>;

/** The home's title and description in the other guest languages, as the team typed or accepted them. */
export async function listingTranslations(actor: Authorized, listingId: string): Promise<{ title: Localized; description: Localized } | null> {
  const l = await db.listing.findFirst({ where: { id: listingId, organizationId: actor.organizationId }, select: { titleTranslations: true, descriptionTranslations: true } });
  return l && { title: readLocalized(l.titleTranslations), description: readLocalized(l.descriptionTranslations) };
}

/**
 * Biens → a home → « Textes » → « Traductions »: replaces the title and description of the guest languages given
 * (French is the fiche itself and is never touched here); a blank text removes that language, which then falls back
 * to English, then French, on the public site. Lengths are checked by the action; they are cut here all the same.
 */
export async function saveListingTranslations(actor: Authorized, listingId: string, input: ListingTranslations): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const l = await tx.listing.findFirst({ where: { id: listingId, organizationId }, select: { id: true, titleTranslations: true, descriptionTranslations: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    const titles: Localized = readLocalized(l.titleTranslations);
    const descriptions: Localized = readLocalized(l.descriptionTranslations);
    const changed: string[] = [];
    for (const locale of GUEST_LOCALES) {
      if (locale === "fr") continue;
      const given = input[locale];
      if (!given) continue;
      const title = given.title.replace(/\s+/g, " ").trim().slice(0, LISTING_TITLE_MAX);
      const description = given.description.replace(/\r\n?/g, "\n").trim().slice(0, LISTING_DESCRIPTION_MAX);
      if ((titles[locale] ?? "") !== title || (descriptions[locale] ?? "") !== description) changed.push(locale);
      if (title) titles[locale] = title;
      else delete titles[locale];
      if (description) descriptions[locale] = description;
      else delete descriptions[locale];
    }
    if (changed.length === 0) return;
    await tx.listing.update({ where: { id: l.id }, data: { titleTranslations: titles, descriptionTranslations: descriptions } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "listing.translations_updated", targetType: "listing", targetId: l.id, details: { languages: changed } });
  });
}
