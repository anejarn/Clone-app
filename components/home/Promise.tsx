import { ArrowRight, BadgeCheck, ConciergeBell, KeyRound, ShieldCheck } from "lucide-react";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import type { SiteMessages } from "@/lib/i18n/site";

const ICONS = [KeyRound, ConciergeBell, ShieldCheck, BadgeCheck];

/**
 * What a stay with Sigma promises, on the home page: welcomed in person, a concierge every day, inspected homes and
 * clear prices. Texts in lib/i18n/site (`pages.promise`); the four points are the company's own commitments.
 */
export function Promise({ t }: { t: SiteMessages["pages"]["promise"] }) {
  const items = [t.items.a, t.items.b, t.items.c, t.items.d];
  return (
    <section aria-labelledby="promise-title" className="relative my-14 overflow-hidden rounded-xl bg-brand-deep text-white md:my-20" data-testid="home-promise">
      <div aria-hidden className="sigma-pattern pointer-events-none absolute inset-0 opacity-[0.26]" />
      <div aria-hidden className="pointer-events-none absolute -start-32 -top-32 size-96 rounded-full bg-terracotta/40 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -end-24 size-96 rounded-full bg-gold/30 blur-3xl" />
      <div className="relative grid gap-10 px-6 py-12 md:px-12 md:py-16 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16">
        <div>
          <p className="text-caption font-semibold uppercase tracking-[0.14em] text-gold">{t.eyebrow}</p>
          <h2 id="promise-title" className="mt-4 font-display text-title-l font-semibold md:text-[40px] md:leading-[46px]">
            {t.title}
          </h2>
          <p className="mt-4 max-w-[46ch] text-body-l leading-6 text-white/85">{t.lead}</p>
          <Link href="/homes" className="mt-8 inline-flex h-12 items-center gap-2 rounded-pill bg-white px-7 font-semibold text-brand-deep shadow-e3 transition hover:-translate-y-0.5 hover:bg-brand-tint">
            {t.cta}
            <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Link>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {items.map((it, i) => {
            const Icon = ICONS[i];
            return (
              <li key={it.title} className="rounded-lg bg-white/[0.07] p-5 ring-1 ring-white/15 backdrop-blur-sm transition hover:bg-white/[0.12]">
                <span className="grid size-11 place-items-center rounded-full bg-gold text-brand-deep">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-title-s font-semibold">{it.title}</h3>
                <p className="mt-2 text-caption leading-5 text-white/80">{it.text}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
