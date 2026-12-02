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
    <section className="relative mb-10 overflow-hidden rounded-lg bg-brand-deep text-white md:mb-12" data-testid="home-hero">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "radial-gradient(circle at 85% 15%, rgb(255 255 255 / 0.16), transparent 42%), radial-gradient(circle at 10% 110%, rgb(255 255 255 / 0.12), transparent 45%), repeating-conic-gradient(from 45deg at 50% 50%, rgb(255 255 255 / 0.035) 0deg 90deg, transparent 90deg 180deg)",
          backgroundSize: "auto, auto, 44px 44px",
        }}
      />
      <div className="relative grid gap-8 px-5 py-9 md:px-10 md:py-14 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-12">
        <div className="min-w-0">
          <p className="text-caption font-semibold uppercase tracking-[0.14em] text-white/80">{h.eyebrow}</p>
          <h1 className="mt-3 max-w-[18ch] text-display font-semibold tracking-tight md:text-[44px] md:leading-[48px]">{m.pages.meta.homeHeading}</h1>
          <p className="mt-4 max-w-[52ch] text-body-l leading-6 text-white/90">{h.lead}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/homes" className="inline-flex h-12 items-center gap-2 rounded-sm bg-white px-6 font-semibold text-brand-deep transition-colors hover:bg-brand-tint">
              {h.ctaHomes}
              <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
            <Link href="/services" className="inline-flex h-12 items-center rounded-sm border border-white/60 px-6 font-semibold text-white transition-colors hover:bg-white/10">
              {h.ctaServices}
            </Link>
          </div>
          <ul className="mt-7 flex flex-col gap-2 text-caption text-white/90 md:flex-row md:flex-wrap md:gap-x-6">
            {[h.points.a, h.points.b, h.points.c].map((p) => (
              <li key={p} className="flex items-center gap-2">
                <Check className="size-4 shrink-0" aria-hidden="true" />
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
                  <li key={s.id} className={`flex items-center gap-4 rounded-md bg-white p-4 text-ink shadow-e3 ${i === 1 ? "lg:ms-8" : ""}`}>
                    <span className="grid size-12 shrink-0 place-items-center rounded-md bg-brand-tint text-brand">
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
