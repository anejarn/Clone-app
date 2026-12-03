import { ArrowRight, BookOpenCheck, CalendarCheck, Car, ChefHat, ConciergeBell, Mountain, Plane, ShoppingBasket, Sparkles, SprayCan, type LucideIcon } from "lucide-react";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import type { ServiceCategory } from "@/lib/generated/prisma/enums";
import { guestPrice, isolate } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { fill, type SiteMessages } from "@/lib/i18n/site";
import type { PublicService } from "@/lib/server/concierge/public";

type Texts = SiteMessages["pages"]["concierge"];

export const SERVICE_ICON: Record<ServiceCategory, LucideIcon> = {
  CAR: Car,
  ACTIVITY: Mountain,
  TRANSFER: Plane,
  CHEF: ChefHat,
  HAMMAM: Sparkles,
  CLEANING: SprayCan,
  GROCERIES: ShoppingBasket,
  OTHER: ConciergeBell,
};

/** « Dès 450 MAD par personne », or « Sur devis ». */
export function servicePrice(s: Pick<PublicService, "priceCents" | "pricingModel">, t: Texts, locale: GuestLocale): string {
  if (s.priceCents == null || s.pricingModel === "ON_QUOTE") return t.onQuote;
  return `${fill(t.from, { price: isolate(guestPrice(s.priceCents, locale), locale) })} ${t.unit[s.pricingModel]}`;
}

const STEP_ICONS = [CalendarCheck, BookOpenCheck, ConciergeBell];

/**
 * The home page's concierge showcase: what a stay with Sigma adds to a home — the real catalogue (sale prices), how
 * ordering works, and the way to the homes. Nothing is ordered here: services are asked from the welcome guide.
 */
export function ConciergeShowcase({ services, t, locale, more = true }: { services: PublicService[]; t: Texts; locale: GuestLocale; more?: boolean }) {
  if (services.length === 0) return null;
  return (
    <section aria-labelledby="concierge-showcase" className="relative my-12 overflow-hidden rounded-xl bg-sand md:my-16" data-testid="concierge-showcase">
      <div aria-hidden className="sigma-pattern-ink pointer-events-none absolute -end-20 -top-20 size-96 rounded-full opacity-[0.18]" />
      <div className="relative px-6 py-10 md:px-12 md:py-14">
        <div className="max-w-[720px]">
          <h2 id="concierge-showcase" className="title-rule font-display text-title-l font-semibold text-brand-deep md:text-[40px] md:leading-[46px]">
            {t.title}
          </h2>
          <p className="mt-3 text-body-l leading-6 text-ink">{t.lead}</p>
        </div>

        <ul className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {services.slice(0, 6).map((s) => {
            const Icon = SERVICE_ICON[s.category];
            return (
              <li key={s.id} className="flex gap-4 rounded-lg bg-white p-5 shadow-e1 transition duration-300 ease-standard hover:-translate-y-0.5 hover:shadow-card" data-testid="showcase-service">
                <span className="grid size-12 shrink-0 place-items-center rounded-md bg-brand text-white">
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-micro font-semibold uppercase tracking-wide text-terracotta">{t.category[s.category]}</p>
                  <h3 className="mt-0.5 font-semibold leading-5">{s.title}</h3>
                  {s.description && <p className="mt-1 line-clamp-2 text-caption text-ink-muted">{s.description}</p>}
                  <p className="mt-2 text-caption font-semibold text-brand-deep">{servicePrice(s, t, locale)}</p>
                </div>
              </li>
            );
          })}
        </ul>

        <h3 className="mt-12 font-display text-title font-semibold text-brand-deep">{t.how}</h3>
        <ol className="mt-4 grid gap-5 md:grid-cols-3">
          {[t.steps.a, t.steps.b, t.steps.c].map((step, i) => {
            const Icon = STEP_ICONS[i] ?? ConciergeBell;
            return (
              <li key={step.title} className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-white text-brand shadow-e1">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">
                    {i + 1}. {step.title}
                  </p>
                  <p className="mt-1 text-caption text-ink-muted">{step.text}</p>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
          <Link href="/homes" className="inline-flex h-12 items-center gap-2 rounded-pill bg-brand px-7 font-semibold text-white shadow-e3 transition hover:-translate-y-0.5 hover:bg-brand-strong">
            {t.cta}
            <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Link>
          {more && (
            <Link href="/services" className="font-semibold text-brand-deep underline underline-offset-4">
              {t.all}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
