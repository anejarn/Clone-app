import type { ReactNode } from "react";
import { DocumentLang } from "@/components/guide/DocumentLang";
import { LOCALE_INFO, type GuestLocale } from "@/lib/i18n/locales";
import { siteMessages } from "@/lib/i18n/site";
import { guestLanguage } from "@/lib/server/guest-locale";
import { SiteI18nProvider } from "./SiteI18n";

/**
 * The frame of every guest page of the site: it reads the page's language (the address's prefix, else the visitor's
 * remembered choice: lib/server/guest-locale.ts), marks the content with lang and dir (Arabic: right to left), and
 * gives the client components their texts. The root layout's <html lang="fr"> is corrected before first paint by
 * its inline script and kept right by DocumentLang on client-side navigations.
 */
export async function GuestShell({ children, locale: given }: { children: ReactNode; locale?: GuestLocale }) {
  const language = await guestLanguage();
  const locale = given ?? language.locale;
  const dir = LOCALE_INFO[locale].dir;
  return (
    <div lang={locale} dir={dir} data-testid="guest-shell" data-locale={locale} className="guest-shell">
      <DocumentLang lang={locale} dir={dir} />
      <SiteI18nProvider locale={locale} dir={dir} sticky={language.sticky} ui={siteMessages(locale).ui}>
        {children}
      </SiteI18nProvider>
    </div>
  );
}
