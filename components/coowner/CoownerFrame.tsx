import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/layout/Logo";
import { OwnerSignOut } from "@/components/owner/OwnerSignOut";
import { COOWNER_LOCALE_INFO, COOWNER_LOCALES, type CoownerLocale, type CoownerMessages } from "@/lib/i18n/coowner";

export type CoownerSection = "dashboard" | "account" | "expenses" | "tickets" | "assemblies" | "services" | "security";

/**
 * The copropriétaires' portal frame (V2-5), mobile first like the owner and partner portals: brand row with the
 * language switcher and sign-out, the copropriété's sections as tabs (and a switcher when the account belongs to several
 * copropriétés), then the page. Everything inside carries the language and its direction (dir="rtl" in Arabic).
 */
export function CoownerFrame({
  locale,
  t,
  active,
  here,
  copro,
  others = [],
  title,
  intro,
  children,
}: {
  locale: CoownerLocale;
  t: CoownerMessages;
  active: CoownerSection | null;
  here: string;
  copro: { id: string; name: string } | null;
  others?: { id: string; name: string }[];
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  const dir = COOWNER_LOCALE_INFO[locale].dir;
  const base = copro ? `/copropriete/${copro.id}` : null;
  const nav: { key: CoownerSection; href: string }[] = base
    ? [
        { key: "dashboard", href: base },
        { key: "account", href: `${base}/compte` },
        { key: "expenses", href: `${base}/depenses` },
        { key: "tickets", href: `${base}/tickets` },
        { key: "assemblies", href: `${base}/assemblees` },
        { key: "services", href: `${base}/services` },
        { key: "security", href: "/copropriete/securite" },
      ]
    : [{ key: "security", href: "/copropriete/securite" }];
  return (
    <div lang={locale} dir={dir} className="min-h-dvh bg-surface-2" data-testid="coowner-portal">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-3 px-4 py-3 md:px-8">
          <Link href="/copropriete" className="flex min-w-0 items-center gap-2 text-brand">
            <LogoMark className="size-7 shrink-0" />
            <span className="truncate font-semibold text-ink">{t.brand}</span>
          </Link>
          <div className="flex items-center gap-1">
            <nav aria-label={t.language} className="flex items-center">
              {COOWNER_LOCALES.map((l) => (
                <a
                  key={l}
                  href={`/copropriete/langue?l=${l}&retour=${encodeURIComponent(here)}`}
                  lang={l}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={`inline-flex h-10 min-w-10 items-center justify-center rounded-sm px-2 text-caption font-semibold ${l === locale ? "bg-ink text-white" : "text-ink-muted hover:bg-surface-2"}`}
                >
                  {l === "ar" ? "ع" : l.toUpperCase()}
                  <span className="sr-only"> {COOWNER_LOCALE_INFO[l].nativeName}</span>
                </a>
              ))}
            </nav>
            <OwnerSignOut label={t.signOut} />
          </div>
        </div>
        {copro && others.length > 0 && (
          <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-2 px-4 pb-2 text-caption md:px-8">
            <span className="font-semibold">{copro.name}</span>
            <span aria-hidden="true">·</span>
            <span className="text-ink-muted">{t.switcher} :</span>
            {others.map((o) => (
              <Link key={o.id} href={`/copropriete/${o.id}`} className="underline">
                {o.name}
              </Link>
            ))}
          </div>
        )}
        <nav aria-label={t.nav.label} className="mx-auto max-w-[1100px] overflow-x-auto px-4 md:px-8">
          <ul className="flex gap-1 pb-2">
            {nav.map((n) => (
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

export { OwnerFallback as CoownerFallback, card } from "@/components/owner/OwnerFrame";
