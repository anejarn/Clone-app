"use client";

import Link from "next/link";
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from "react";
import { fill, plural, type Plural } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";
import { fr } from "@/lib/i18n/site/fr";
import type { SiteUi } from "@/lib/i18n/site";

/**
 * The guest pages' language in the browser: the locale and the `ui` part of its catalog (lib/i18n/site), given once
 * per page by GuestShell (server) and read by the client components (header, search, calendar, forms). Without a
 * provider (unit tests, a component rendered outside a guest page) the texts are the French source.
 */
interface SiteI18n {
  locale: GuestLocale;
  dir: "ltr" | "rtl";
  /** Links to the private guest pages keep the language prefix too (lib/server/guest-locale.ts GuestLanguage). */
  sticky: boolean;
  /** False outside a guest page (no GuestShell above): French texts, no language selector. */
  multilingual: boolean;
  t: SiteUi;
}

const Context = createContext<SiteI18n>({ locale: "fr", dir: "ltr", sticky: false, multilingual: false, t: fr.ui });

export function SiteI18nProvider({ locale, dir, sticky, ui, children }: { locale: GuestLocale; dir: "ltr" | "rtl"; sticky: boolean; ui: SiteUi; children: ReactNode }) {
  const value = useMemo(() => ({ locale, dir, sticky, multilingual: true, t: ui }), [locale, dir, sticky, ui]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSiteI18n(): SiteI18n & { fill: typeof fill; plural: (forms: Plural, n: number, vars?: Record<string, string | number>) => string; href: (href: string) => string } {
  const v = useContext(Context);
  return useMemo(
    () => ({
      ...v,
      fill,
      plural: (forms: Plural, n: number, vars?: Record<string, string | number>) => plural(forms, n, v.locale, vars),
      href: (href: string) => localizeHref(href, v.locale, v.sticky),
    }),
    [v],
  );
}

/**
 * next/link to an internal address, in the page's language: a public page gets its /{locale} prefix (so a visitor
 * and a search engine stay in one language), a private guest page too when the page's language is not the
 * visitor's own; anything else is left as it is. Usable from Server Components.
 */
export function LocaleLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const { locale, sticky } = useContext(Context);
  return <Link href={localizeHref(href, locale, sticky)} {...props} />;
}
