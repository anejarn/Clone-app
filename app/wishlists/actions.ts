"use server";

import { z } from "zod";
import { matchLocale } from "@/lib/i18n/locales";
import { cardsByIds } from "@/lib/server/catalog";
import type { CardData } from "@/lib/server/cards";
import { publicOrgId } from "@/lib/server/org";
import { idSchema } from "@/lib/server/schemas";

const idsSchema = z.array(idSchema).max(500);

/** Card data for saved ids, in the page's language. Public listing data only, so it doesn't need a session. */
export async function getSavedCards(ids: string[], locale?: string): Promise<CardData[]> {
  return cardsByIds(await publicOrgId(), idsSchema.parse(ids), matchLocale(typeof locale === "string" ? locale : null) ?? "fr");
}
