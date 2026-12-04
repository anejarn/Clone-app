import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { LogoMark, Wordmark } from "@/components/layout/Logo";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { guestLocale } from "@/lib/server/guest-locale";

type F = SiteMessages["pages"]["footer"];

/** Only links to pages that exist (tests/e2e/help.spec.ts opens every one). Labels are keys of the footer's texts. */
const COLUMNS: { title: keyof F; links: { label: keyof F; href: string }[] }[] = [
  {
    title: "assistance",
    links: [
      { label: "help", href: "/aide" },
      { label: "searchHome", href: "/aide#rechercher" },
      { label: "staysAndCancellation", href: "/aide#sejours" },
      { label: "wishlistsNoAccount", href: "/aide#favoris" },
      { label: "account", href: "/aide#compte" },
      { label: "cookies", href: "/aide#cookies" },
    ],
  },
  {
    title: "owners",
    links: [
      { label: "entrust", href: "/aide#proprietaires" },
      { label: "management", href: "/aide#gestion" },
      { label: "license", href: "/aide#autorisation" },
    ],
  },
  {
    title: "sigma",
    links: [
      { label: "homes", href: "/homes" },
      { label: "experiences", href: "/experiences" },
      { label: "concierge", href: "/services" },
      { label: "wishlists", href: "/wishlists" },
      { label: "trips", href: "/trips" },
      { label: "signIn", href: "/login" },
    ],
  },
];

/** The site's footer, in the page's language: links, the language selector, and the languages the team answers in. */
export async function Footer() {
  const f = siteMessages(await guestLocale()).pages.footer;
  return (
    <footer className="relative overflow-hidden bg-brand-deep pb-24 text-white md:pb-8">
      <div aria-hidden className="sigma-pattern pointer-events-none absolute inset-0 opacity-[0.22]" />
      <div className="gutter relative mx-auto max-w-[1760px]">
        <h2 className="sr-only">{f.heading}</h2>
        {/* The lockup, then the languages the team answers in, on every guest page. */}
        <div className="flex flex-col gap-5 pt-12 md:flex-row md:items-center md:justify-between">
          <span className="flex items-center gap-2.5">
            <LogoMark className="size-9" />
            <Wordmark className="text-[20px]" />
          </span>
          <p className="text-white/80" data-testid="support-languages">
            {f.support}
          </p>
        </div>
        <div className="mt-10 grid gap-6 border-t border-white/15 py-10 md:grid-cols-3">
          {COLUMNS.map((col) => (
            <section key={col.title} className="max-md:border-b max-md:border-white/15 max-md:pb-6 max-md:last:border-0">
              <h3 className="mb-4 font-display text-title-s font-semibold text-gold">{f[col.title]}</h3>
              <ul className="space-y-4">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="text-white/85 transition-colors hover:text-white hover:underline">
                      {f[l.label]}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="flex flex-col-reverse gap-4 border-t border-white/15 pt-6 lg:flex-row lg:items-center lg:justify-between">
          <p className="text-white/80">{f.copyright}</p>
          {/* The language selector; prices are in dirhams everywhere (indicative equivalents next to a stay's total). */}
          <div className="flex items-center gap-6 font-medium" data-testid="footer-locale">
            <LanguageSwitcher variant="footer" />
            <span>{f.currency}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
