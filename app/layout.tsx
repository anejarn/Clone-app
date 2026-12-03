import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import { CookieConsent } from "@/components/layout/CookieConsent";
import { TitleFallback } from "@/components/layout/TitleFallback";
import { WishlistSync } from "@/components/layout/WishlistSync";
import { GUEST_LOCALES, GUEST_LOCALE_COOKIE, RTL_LANGUAGES, type GuestLocale } from "@/lib/i18n/locales";
import { siteMessages } from "@/lib/i18n/site";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
/** Headings of the guest pages (font-display): a warm serif next to Inter. */
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "Sigma · Locations et conciergerie à Marrakech",
    template: "%s · Sigma",
  },
  description: "Logements à Marrakech, quartier par quartier, avec les activités et les services de conciergerie de Sigma.",
};

/**
 * The document's language before first paint. This layout is a static shell (<html lang="fr">) and cannot read the
 * request; the guest pages are in seven languages. This tiny inline script sets lang and dir on <html> from the
 * address's language prefix (/es/…), else — on the private guest pages — from the visitor's language cookie, so
 * that Arabic is laid out right to left from the first frame. The page content carries lang and dir itself
 * (GuestShell), and DocumentLang keeps <html> right on client-side navigations. Team space, owner portal and guide
 * links handle their own language.
 */
const LOCALES = GUEST_LOCALES.join("|");
const RTL = GUEST_LOCALES.filter((l) => RTL_LANGUAGES.has(l)).join("|");
const DOCUMENT_LANG_SCRIPT = `(function(){try{var p=location.pathname,m=p.match(/^\\/(${LOCALES})(\\/|$)/),l=m?m[1]:null;if(!l&&!/^\\/(admin|proprietaire|partenaire|copropriete|guide|invitation|etat)(\\/|$)/.test(p)){var c=document.cookie.match(/(?:^|; )${GUEST_LOCALE_COOKIE}=(${LOCALES})(?:;|$)/);l=c?c[1]:null}if(l){var d=document.documentElement;d.lang=l;d.dir=/^(${RTL})$/.test(l)?"rtl":"ltr"}}catch(e){}})();`;

/** The cookie notice in every guest language: it is rendered by this static layout, which doesn't know the page's. */
const COOKIE_NOTICES = Object.fromEntries(GUEST_LOCALES.map((l) => [l, siteMessages(l).ui.cookies])) as Record<GuestLocale, ReturnType<typeof siteMessages>["ui"]["cookies"]>;

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${inter.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: DOCUMENT_LANG_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        {children}
        <CookieConsent notices={COOKIE_NOTICES} />
        <WishlistSync />
        {/* A title while a page's own (streamed) title is on its way: components/layout/TitleFallback.tsx. */}
        <TitleFallback title="Sigma" />
      </body>
    </html>
  );
}
