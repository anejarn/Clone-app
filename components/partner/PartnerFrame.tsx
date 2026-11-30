import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/layout/Logo";
import { OwnerSignOut } from "@/components/owner/OwnerSignOut";
import { PARTNER_LOCALE_INFO, PARTNER_LOCALES, type PartnerLocale, type PartnerMessages } from "@/lib/i18n/partner";

export type PartnerSection = "requests" | "statements" | "security";

const NAV: { key: PartnerSection; href: string }[] = [
  { key: "requests", href: "/partenaire" },
  { key: "statements", href: "/partenaire/releves" },
  { key: "security", href: "/partenaire/securite" },
];

/**
 * The partner portal's frame (V2-2), mobile first like the owner portal's: brand row with the language switcher and
 * sign-out, the sections as tabs, then the page. Everything inside carries the language and its direction (dir="rtl"
 * in Arabic).
 */
export function PartnerFrame({ locale, t, active, here, title, intro, children }: { locale: PartnerLocale; t: PartnerMessages; active: PartnerSection; here: string; title: string; intro?: ReactNode; children: ReactNode }) {
  const dir = PARTNER_LOCALE_INFO[locale].dir;
  return (
    <div lang={locale} dir={dir} className="min-h-dvh bg-surface-2" data-testid="partner-portal">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-3 px-4 py-3 md:px-8">
          <Link href="/partenaire" className="flex items-center gap-2 text-brand">
            <LogoMark className="size-7" />
            <span className="font-semibold text-ink">{t.brand}</span>
          </Link>
          <div className="flex items-center gap-1">
            <nav aria-label={t.language} className="flex items-center">
              {PARTNER_LOCALES.map((l) => (
                <a
                  key={l}
                  href={`/partenaire/langue?l=${l}&retour=${encodeURIComponent(here)}`}
                  lang={l}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={`inline-flex h-10 min-w-10 items-center justify-center rounded-sm px-2 text-caption font-semibold ${l === locale ? "bg-ink text-white" : "text-ink-muted hover:bg-surface-2"}`}
                >
                  {l === "ar" ? "ع" : l.toUpperCase()}
                  <span className="sr-only"> {PARTNER_LOCALE_INFO[l].nativeName}</span>
                </a>
              ))}
            </nav>
            <OwnerSignOut label={t.signOut} />
          </div>
        </div>
        <nav aria-label={t.nav.label} className="mx-auto max-w-[1100px] overflow-x-auto px-4 md:px-8">
          <ul className="flex gap-1 pb-2">
            {NAV.map((n) => (
              <li key={n.key}>
                <Link
                  href={n.href}
                  aria-current={n.key === active ? "page" : undefined}
                  className={`inline-flex h-10 items-center whitespace-nowrap rounded-full px-4 text-body font-medium ${n.key === active ? "bg-ink text-white" : "text-ink hover:bg-surface-2"}`}
                >
                  {t.nav[n.key]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-10">
        <h1 className="text-title-l font-semibold md:text-display">{title}</h1>
        {intro && <p className="mt-2 max-w-2xl text-ink-muted">{intro}</p>}
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}

export { OwnerFallback as PartnerFallback, card } from "@/components/owner/OwnerFrame";
