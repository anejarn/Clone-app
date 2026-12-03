import { ArrowRight, Check } from "lucide-react";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import type { GuestLocale } from "@/lib/i18n/locales";
import type { SiteMessages } from "@/lib/i18n/site";
import type { PublicService } from "@/lib/server/concierge/public";
import { SERVICE_ICON, servicePrice } from "./ConciergeShowcase";

/** What makes a stay first: an outing, a dinner at home, a hammam; then the practical services. */
const TEASER_ORDER = ["ACTIVITY", "CHEF", "HAMMAM", "CAR", "TRANSFER", "GROCERIES"];

/**
 * The home page's opening: what Sigma is in one sentence — a home in Marrakech and the stay around it — with three
 * services of the real catalogue as a foretaste. Majorelle blue, white text (12.9:1); the pattern is decorative.
 */
export function Hero({ m, services, locale }: { m: SiteMessages; services: PublicService[]; locale: GuestLocale }) {
  const h = m.pages.hero;
  // One service per category first, so the foretaste shows the range (an activity, a chef, a hammam…).
  const seen = new Set<string>();
  const rank = (c: string) => (TEASER_ORDER.indexOf(c) + 1 || TEASER_ORDER.length + 1);
  const teasers = [...services]
    .sort((x, y) => rank(x.category) - rank(y.category))
    .filter((s) => s.priceCents != null && !seen.has(s.category) && seen.add(s.category))
    .slice(0, 3);
  return (
    <section className="relative mb-12 overflow-hidden rounded-xl bg-brand-deep shadow-card text-white md:mb-12" data-testid="home-hero">
      <div aria-hidden className="sigma-pattern pointer-events-none absolute inset-0 opacity-[0.09]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 90% 0%, rgb(217 164 65 / 0.35), transparent 45%), radial-gradient(ellipse at 0% 100%, rgb(173 78 39 / 0.35), transparent 50%)",
        }}
      />
      <div className="relative grid gap-8 px-6 py-10 md:px-12 md:py-16 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-12">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-pill bg-white/10 px-3 py-1 text-caption font-semibold uppercase tracking-[0.14em] text-white/90 ring-1 ring-white/20"><span aria-hidden className="size-1.5 rounded-full bg-gold" />{h.eyebrow}</p>
          <h1 className="mt-5 max-w-[18ch] font-display text-[34px] font-semibold leading-[40px] tracking-[-0.01em] md:text-[54px] md:leading-[60px]">{m.pages.meta.homeHeading}</h1>
          <p className="mt-4 max-w-[52ch] text-body-l leading-6 text-white/90">{h.lead}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/homes" className="inline-flex h-12 items-center gap-2 rounded-pill bg-white px-7 font-semibold text-brand-deep shadow-e3 transition hover:-translate-y-0.5 hover:bg-brand-tint">
              {h.ctaHomes}
              <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
            <Link href="/services" className="inline-flex h-12 items-center rounded-pill border border-white/50 px-7 font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/10">
              {h.ctaServices}
            </Link>
          </div>
          <ul className="mt-7 flex flex-col gap-2 text-caption text-white/90 md:flex-row md:flex-wrap md:gap-x-6">
            {[h.points.a, h.points.b, h.points.c].map((p) => (
              <li key={p} className="flex items-center gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-gold/90 text-brand-deep"><Check className="size-3" strokeWidth={3} aria-hidden="true" /></span>
                {p}
              </li>
            ))}
          </ul>
        </div>

        {teasers.length > 0 && (
          <div className="min-w-0" data-testid="hero-teasers">
            <p className="mb-3 text-caption font-semibold uppercase tracking-[0.14em] text-white/80">{h.teaser}</p>
            <ul className="space-y-3">
              {teasers.map((s, i) => {
                const Icon = SERVICE_ICON[s.category];
                return (
                  <li key={s.id} className={`flex items-center gap-4 rounded-lg bg-white/95 p-4 text-ink shadow-modal ring-1 ring-white/40 backdrop-blur transition hover:-translate-y-0.5 ${i === 1 ? "lg:ms-8" : ""}`}>
                    <span className="grid size-12 shrink-0 place-items-center rounded-md bg-terracotta-tint text-terracotta">
                      <Icon className="size-6" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold leading-5">{s.title}</p>
                      <p className="text-caption text-ink-muted">{servicePrice(s, m.pages.concierge, locale)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
