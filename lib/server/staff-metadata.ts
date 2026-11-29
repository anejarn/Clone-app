import "server-only";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { cache } from "react";
import { staffLocale, staffMessages, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { auth } from "./auth";

/**
 * Browser-tab titles of the back-office in the member's language (lib/i18n/staff `titles`, keyed by the French
 * title): `export const generateMetadata = staffTitle("Biens");` gives « Biens · Espace équipe Sigma ». The language is read from the session (French for
 * anyone else); access itself is checked by the page. Admin pages are dynamic, so the metadata streams with them.
 */
const viewerLocale = cache(async (): Promise<StaffLocale> => {
  const session = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true } }).catch(() => null);
  return staffLocale((session?.user as { interfaceLocale?: unknown } | undefined)?.interfaceLocale);
});

export function staffTitle(french: keyof StaffMessages["titles"]): () => Promise<Metadata> {
  return async () => {
    const t = staffMessages(await viewerLocale());
    // Absolute: the frame's template (app/admin/layout.tsx) is French, and a layout's metadata is not always read
    // again on a client-side navigation (after the language switch).
    return { title: { absolute: t.meta.titleTemplate.replace("%s", t.titles[french]) } };
  };
}
