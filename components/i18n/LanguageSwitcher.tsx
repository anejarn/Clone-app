"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, Globe } from "lucide-react";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "@/lib/cn";
import { GUEST_LOCALES, GUEST_LOCALE_COOKIE, GUEST_LOCALE_COOKIE_MAX_AGE, LOCALE_INFO, type GuestLocale } from "@/lib/i18n/locales";
import { isPublicPath, localizeHref, unlocalizedPath } from "@/lib/i18n/paths";
import { useSiteI18n } from "./SiteI18n";

/**
 * Where choosing `locale` leads from `pathname`: a public page has one address per language (/es/…); a private page
 * keeps its plain address and goes through /langue, which remembers the choice (cookie) on the server. `rest` is the
 * query and fragment to keep.
 */
export function languageHref(pathname: string, rest: string, locale: GuestLocale): string {
  const path = unlocalizedPath(pathname);
  if (isPublicPath(path)) return localizeHref(path + rest, locale);
  return `/langue?l=${locale}&retour=${encodeURIComponent(path + rest)}`;
}

/**
 * The language selector of every guest page (header and footer): the seven languages by their own names. Plain
 * links, so each language of a public page is a real address a search engine can follow. Choosing a language is
 * what remembers it: the click writes the language cookie (a year; the only moment it is ever set) and adds the
 * current query and fragment, which the server render doesn't know.
 */
export function LanguageSwitcher({ variant }: { variant: "header" | "footer" }) {
  const { multilingual } = useSiteI18n();
  // Only on the guest pages (GuestShell): the pages shared with the team and the owners are in French.
  if (!multilingual) return null;
  // The current address is request-time data: nothing of it is in a prerendered shell.
  return (
    <Suspense fallback={null}>
      <Switcher variant={variant} />
    </Suspense>
  );
}

function Switcher({ variant }: { variant: "header" | "footer" }) {
  const { locale, t } = useSiteI18n();
  const pathname = usePathname() ?? "/";
  const here = LOCALE_INFO[locale];
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        data-testid={`language-switcher-${variant}`}
        aria-label={`${t.language.choose} · ${here.nativeName}`}
        className={cn(
          "flex items-center gap-2 font-medium",
          variant === "header" ? "h-10 rounded-full bg-surface-3 px-3 hover:bg-line-soft data-[state=open]:shadow-e1" : "rounded-sm underline-offset-2 hover:underline",
        )}
      >
        <Globe aria-hidden className="size-4" />
        <span lang={locale} className={variant === "header" ? "text-caption uppercase" : undefined}>
          {variant === "header" ? locale : here.nativeName}
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={8} aria-label={t.language.label} className="z-50 w-52 animate-pop-in rounded-lg bg-white py-2 shadow-popover" data-testid="language-menu">
          {GUEST_LOCALES.map((l) => (
            <Menu.Item key={l} asChild>
              <a
                href={languageHref(pathname, "", l)}
                hrefLang={LOCALE_INFO[l].hreflang}
                lang={l}
                dir={LOCALE_INFO[l].dir}
                aria-current={l === locale ? "true" : undefined}
                data-locale={l}
                onClick={(e) => {
                  document.cookie = `${GUEST_LOCALE_COOKIE}=${l}; path=/; max-age=${GUEST_LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
                  // The query and the fragment of the page being read (dates searched, help section).
                  e.currentTarget.href = languageHref(pathname, window.location.search + window.location.hash, l);
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-body outline-none data-[highlighted]:bg-surface-2"
              >
                <span className={cn(l === locale && "font-semibold")}>{LOCALE_INFO[l].nativeName}</span>
                {l === locale && <Check aria-hidden className="size-4 text-brand" />}
              </a>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
