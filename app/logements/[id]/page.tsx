import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Check, Star } from "lucide-react";
import { cache, type ReactNode } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { NeighbourhoodMap } from "@/components/listing/NeighbourhoodMap";
import { PhotoGallery } from "@/components/listing/PhotoGallery";
import { BAND_TITLE, PageBand } from "@/components/layout/PageBand";
import { SaveButton } from "@/components/listing/SaveButton";
import { SERVICE_ICON, servicePrice } from "@/components/home/ConciergeShowcase";
import { getPublicServices } from "@/lib/data/repo";
import { StayPlanner } from "@/components/listing/StayPlanner";
import { indicativeRates } from "@/lib/i18n/currency";
import { fill, guestDate, guestRating, guestTime, plural } from "@/lib/i18n/format";
import { LOCALE_INFO, type GuestLocale } from "@/lib/i18n/locales";
import { pickTranslated } from "@/lib/i18n/localized";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { placeName, placeTagline } from "@/lib/i18n/site/places";
import { isWellFormedId } from "@/lib/ids";
import { MIN_REVIEWS_FOR_RATING } from "@/lib/labels";
import { searchHref } from "@/lib/server/cards";
import { localizeHref } from "@/lib/i18n/paths";
import { jsonLdText, listingJsonLd } from "@/lib/site/seo";
import { guestLocale, siteOrigin } from "@/lib/server/guest-locale";
import { publicMetadata } from "@/lib/server/guest-metadata";
import { listingPage, type ListingPage } from "@/lib/server/listing-page";
import { db } from "@/lib/server/db";
import { publicOrgId } from "@/lib/server/org";
import { parseSearchQuery } from "@/lib/search/params";

/**
 * A home's public page (V2-3, brought forward for V1): photos, facts, description, amenities, rules, cancellation,
 * neighbourhood, the site's reviews, and the central calendar with its prices, into the direct booking request.
 * Only a published home of the public organization opens (proxy.ts answers a real 404 otherwise; checked again
 * here). What it may show: lib/server/listing-page.ts — never the address, exact location, owner, codes or notes.
 * In the address's language (/es/logements/…): the interface from the catalogs, the home's title, description and
 * house rules from the team's translations (English, then French, when a language is missing).
 * Prices and availability are read at request time (today in Marrakech, the latest bookings), so no Suspense shell.
 */
export const instant = false;

/** The public organization's name (the brand of the structured data; never hard-coded). */
const organizationName = cache(async (): Promise<string> => {
  const id = await publicOrgId();
  return (await db.organization.findUnique({ where: { id }, select: { name: true } }))?.name ?? "";
});

const load = cache(async (id: string): Promise<ListingPage | null> => (isWellFormedId(id) ? listingPage(await publicOrgId(), id) : null));

/** The home's own texts in `locale`: the team's translation, else English, else the French fiche. */
function texts(l: ListingPage, locale: GuestLocale) {
  const title = pickTranslated(l.title, l.titleTranslations, locale);
  const description = pickTranslated(l.description, l.descriptionTranslations, locale);
  const houseRules = pickTranslated(l.houseRules, l.houseRulesTranslations, locale);
  return { title, description, houseRules };
}

export async function generateMetadata({ params }: PageProps<"/logements/[id]">): Promise<Metadata> {
  await connection();
  const { id } = await params;
  const l = await load(id);
  if (!l) return { title: siteMessages(await guestLocale()).pages.listing.notFound };
  return publicMetadata(`/logements/${encodeURIComponent(id)}`, (_m, locale) => {
    const x = texts(l, locale);
    return { title: `${x.title.text} · ${placeName(l.place, locale)}`, description: x.description.text.slice(0, 160) };
  });
}

export default async function Page({ params, searchParams }: PageProps<"/logements/[id]">) {
  await connection();
  const [{ id }, raw, locale] = await Promise.all([params, searchParams, guestLocale()]);
  const [l, catalogue] = await Promise.all([load(id), getPublicServices(locale)]);
  if (!l) notFound();
  const q = parseSearchQuery(raw);
  const m = siteMessages(locale);
  const t = m.pages.listing;
  const x = texts(l, locale);
  const place = placeName(l.place, locale);
  const tagline = placeTagline(l.place, locale);
  const type = l.propertyType ? m.pages.propertyTypes[l.propertyType] : m.pages.card.home;
  const hasRating = l.reviewCount >= MIN_REVIEWS_FOR_RATING && l.ratingAvg !== null;
  const rules = x.houseRules.text
    .split("\n")
    .map((r) => r.trim())
    .filter(Boolean);
  const amenityLabels = m.pages.amenities as Record<string, string>;
  const groupLabels = m.pages.amenityGroups as Record<string, string>;
  const groups = Map.groupBy(l.amenities, (a) => a.group);
  const count = (forms: SiteMessages["pages"]["listing"]["guests"], n: number) => plural(forms, n, locale);
  // V2-3: structured data for search engines (schema.org), in the page's language; the neighbourhood's position only.
  const origin = await siteOrigin();
  const absolute = (u: string) => (u.startsWith("http") ? u : origin + u);
  const jsonLd = listingJsonLd({
    url: origin + localizeHref(`/logements/${encodeURIComponent(l.id)}`, locale),
    name: x.title.text,
    description: x.description.text.slice(0, 500),
    images: l.photos.map((p) => absolute(p.url)),
    neighbourhood: place,
    city: "Marrakech",
    country: "MA",
    lat: l.place.lat,
    lng: l.place.lng,
    maxGuests: l.maxGuests,
    bedrooms: l.bedrooms,
    bathrooms: l.bathrooms,
    amenities: l.amenities.map((a) => amenityLabels[a.id] ?? a.label),
    priceCents: l.priceCents,
    rating: hasRating ? { value: l.ratingAvg!, count: l.reviewCount } : null,
    brand: await organizationName(),
    locale: LOCALE_INFO[locale].hreflang,
  });

  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <PageBand
        width="page"
        eyebrow={
          <nav aria-label={t.breadcrumb} className="normal-case tracking-normal">
            <Link href="/homes" className="underline-offset-2 hover:underline">
              {t.homes}
            </Link>
            <span aria-hidden className="mx-1.5">
              /
            </span>
            <Link href={searchHref(l.place.slug, {})} className="underline-offset-2 hover:underline">
              {place}
            </Link>
          </nav>
        }
        title={
          <>
            <h1 className={BAND_TITLE} data-testid="listing-title" lang={x.title.locale} dir={LOCALE_INFO[x.title.locale].dir}>
              {x.title.text}
            </h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-2 text-ink-muted">
              {fill(t.subtitle, { type, place })} ·{" "}
              {hasRating ? (
                <>
                  <span className="sr-only">{t.ratingLabel}</span>
                  {fill(t.rating, { rating: guestRating(l.ratingAvg!, locale), reviews: plural(t.reviewCount, l.reviewCount, locale) })}
                </>
              ) : (
                t.ratingSoon
              )}
              {l.isGuestFavorite && <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-terracotta-tint px-3 py-1 text-caption font-semibold text-terracotta">{m.pages.card.featured}</span>}
            </p>
          </>
        }
        aside={
          <div className="relative size-14 shrink-0 rounded-full bg-white shadow-e1">
            <SaveButton id={l.id} label={x.title.text} />
          </div>
        }
      />
      <main className="gutter mx-auto max-w-[1180px] pb-24 pt-8" data-testid="listing-page">
        <script type="application/ld+json" data-testid="listing-jsonld" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd) }} />

        <PhotoGallery photos={l.photos} title={x.title.text} />

        <div className="mt-10 max-w-[760px] space-y-12 [&>section+section]:border-t [&>section+section]:border-line-soft [&>section+section]:pt-12">
          <section aria-labelledby="facts">
            <h2 id="facts" className="sr-only">
              {t.facts}
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="listing-facts">
              <Fact value={l.maxGuests} label={count(t.guests, l.maxGuests)} />
              <Fact value={l.bedrooms} label={count(t.bedrooms, l.bedrooms)} />
              <Fact value={l.beds} label={count(t.beds, l.beds)} />
              <Fact value={l.bathrooms} label={count(t.bathrooms, l.bathrooms)} />
            </ul>
          </section>

          <section aria-labelledby="about">
            <h2 id="about" className="title-rule mb-4 font-display text-title font-semibold">
              {t.about}
            </h2>
            <p className="whitespace-pre-line leading-relaxed" data-testid="listing-description" lang={x.description.locale} dir={LOCALE_INFO[x.description.locale].dir}>
              {x.description.text}
            </p>
            {x.description.locale !== locale && (
              <p className="mt-3 text-caption text-ink-muted" data-testid="listing-untranslated">
                {fill(t.translatedFrom, { language: LOCALE_INFO[x.description.locale].nativeName })}
              </p>
            )}
          </section>

          {l.amenities.length > 0 && (
            <section aria-labelledby="amenities">
              <h2 id="amenities" className="title-rule mb-5 font-display text-title font-semibold">
                {t.amenities}
              </h2>
              <div className="grid gap-6 sm:grid-cols-2">
                {[...groups].map(([group, items]) => (
                  <div key={group}>
                    <h3 className="mb-2 font-semibold">{groupLabels[group] ?? group}</h3>
                    <ul className="space-y-2.5">
                      {items.map((a) => (
                        <li key={a.id} className="flex items-center gap-2">
                          <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-tint text-brand"><Check className="size-3.5" strokeWidth={2.5} /></span>
                          {locale === "fr" ? a.label : (amenityLabels[a.id] ?? a.label)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          {catalogue.length > 0 && (
            <section aria-labelledby="during-stay" data-testid="listing-services">
              <h2 id="during-stay" className="title-rule mb-2 font-display text-title font-semibold">
                {t.duringStay}
              </h2>
              <p className="mb-5 text-ink-muted">{t.duringStayLead}</p>
              <ul className="grid gap-3 sm:grid-cols-2">
                {catalogue.slice(0, 4).map((s) => {
                  const Icon = SERVICE_ICON[s.category];
                  return (
                    <li key={s.id} className="flex items-center gap-4 rounded-lg border border-line-soft bg-white p-4 shadow-e1">
                      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-terracotta-tint text-terracotta">
                        <Icon className="size-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{s.title}</p>
                        <p className="text-caption text-ink-muted">{servicePrice(s, m.pages.concierge, locale)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <Link href="/services" className="mt-4 inline-block font-semibold text-brand-deep underline underline-offset-4">
                {m.pages.concierge.all}
              </Link>
            </section>
          )}

          <section aria-labelledby="rules">
            <h2 id="rules" className="title-rule mb-4 font-display text-title font-semibold">
              {t.rules}
            </h2>
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              <Term label={t.arrival}>{fill(t.arrivalFrom, { time: guestTime(l.checkInMinutes, locale) })}</Term>
              <Term label={t.departure}>{fill(t.departureBefore, { time: guestTime(l.checkOutMinutes, locale) })}</Term>
              <Term label={t.minStay}>{fill(t.minStayValue, { nights: plural(m.ui.counts.nights, l.minNights, locale) })}</Term>
              <Term label={t.pets}>{l.petsAllowed ? t.petsYes : t.petsNo}</Term>
              <Term label={t.cancellation}>{t.cancellationValue}</Term>
            </dl>
            {rules.length > 0 && (
              <>
                <h3 className="mb-2 mt-5 font-semibold">{t.houseRules}</h3>
                <ul className="list-disc space-y-1 ps-5" data-testid="house-rules" lang={x.houseRules.locale} dir={LOCALE_INFO[x.houseRules.locale].dir}>
                  {rules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section aria-labelledby="where">
            <h2 id="where" className="title-rule mb-4 font-display text-title font-semibold">
              {fill(t.neighbourhood, { place })}
            </h2>
            {tagline && <p className="mb-4 text-ink-muted">{tagline}</p>}
            <NeighbourhoodMap place={{ ...l.place, name: place }} locale={locale} texts={{ title: fill(t.mapTitle, { place }), caption: t.mapCaption, link: t.mapLink }} />
            <Link href={`/quartiers/${l.place.slug}`} className="mt-3 inline-block font-semibold underline underline-offset-2" data-testid="neighbourhood-link">
              {fill(m.pages.neighbourhood.heading, { place })}
            </Link>
          </section>

          <Reviews l={l} hasRating={hasRating} locale={locale} t={t} />
        </div>

        <section aria-labelledby="availability" className="mt-14 rounded-xl bg-sand p-5 md:p-8" id="disponibilites">
          <h2 id="availability" className="title-rule mb-5 font-display text-title font-semibold">
            {t.availability}
          </h2>
          <StayPlanner
            listingId={l.id}
            maxGuests={l.maxGuests}
            petsAllowed={l.petsAllowed}
            basePriceCents={l.priceCents}
            cleaningFeeCents={l.cleaningFeeCents}
            listingMinNights={l.minNights}
            nights={l.nights}
            tax={l.tax}
            eurRateMicros={l.eurRateMicros}
            rates={indicativeRates({ eurRateMicros: l.eurRateMicros })}
            initial={{ checkin: q.checkin, checkout: q.checkout, guests: { adults: q.adults, children: q.children, infants: q.infants, pets: q.pets } }}
          />
        </section>
      </main>
      <Footer />
      <MobileBottomNav active="explore" />
    </GuestShell>
  );
}

function Fact({ value, label }: { value: number; label: string }) {
  return (
    <li className="rounded-lg bg-sand px-4 py-4">
      <span className="block font-display text-title-l font-semibold text-brand-deep">{value}</span>
      <span className="text-caption text-ink-muted">{label}</span>
    </li>
  );
}

function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-semibold">{label}</dt>
      <dd className="text-ink-muted">{children}</dd>
    </div>
  );
}

function Reviews({ l, hasRating, locale, t }: { l: ListingPage; hasRating: boolean; locale: GuestLocale; t: SiteMessages["pages"]["listing"] }) {
  return (
    <section aria-labelledby="reviews" data-testid="listing-reviews">
      <h2 id="reviews" className="title-rule mb-5 font-display text-title font-semibold">
        {hasRating ? fill(t.reviewsWithRating, { rating: guestRating(l.ratingAvg!, locale) }) : t.reviews}
      </h2>
      {l.reviews.length === 0 ? (
        <p className="text-ink-muted">{t.noReviews}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {l.reviews.map((r) => (
            <li key={r.id} className="rounded-lg border border-line-soft bg-white p-5 shadow-e1">
              <div className="flex items-center gap-3">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-body-l font-semibold text-white">
                  {(r.author?.name ?? t.reviewer).charAt(0).toUpperCase()}
                </span>
                <p className="font-semibold">
                  {r.author?.name.split(" ")[0] ?? t.reviewer} <span className="font-normal text-ink-muted">· {guestDate(r.createdAt, locale)}</span>
                </p>
              </div>
              <p className="mt-3 flex items-center gap-1 text-caption font-semibold text-brand-deep">
                <Star aria-hidden className="size-3.5 fill-gold text-gold" />
                <span className="sr-only">{t.reviewRatingLabel}</span>
                {r.rating} / 5
              </p>
              {/* A review is the guest's own words, in the language they wrote it. */}
              <p className="mt-2 whitespace-pre-line" dir="auto">
                {r.body}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
