import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { ListingCard } from "@/components/listing/ListingCard";
import { fill } from "@/lib/i18n/format";
import { siteMessages } from "@/lib/i18n/site";
import { placeName, placeTagline } from "@/lib/i18n/site/places";
import { paragraphs } from "@/lib/site/neighbourhood";
import { editorialText } from "@/lib/site/neighbourhood-editorial";
import { searchHome } from "./search";
import { searchHref } from "@/lib/server/cards";
import { guestLocale } from "@/lib/server/guest-locale";
import { publicMetadata } from "@/lib/server/guest-metadata";
import { neighbourhoodPage, neighbourhoods } from "@/lib/server/neighbourhoods";
import { publicOrgId } from "@/lib/server/org";

/**
 * A neighbourhood's public page (V2-3, SEO): /{locale}/quartiers/<slug>, for every neighbourhood where the organization
 * has a published home: the staff's text in the address's language (else the site's own generic wording), the homes
 * there, links to the search and to the other neighbourhoods. One address per language, hreflang alternates
 * (lib/server/guest-metadata.ts). Unknown slug or no home there: 404.
 */
export const instant = false;

const load = cache(async (slug: string) => neighbourhoodPage(await publicOrgId(), slug));

export async function generateMetadata({ params }: PageProps<"/quartiers/[slug]">): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const page = await load(slug);
  if (!page) return { title: siteMessages(await guestLocale()).pages.notFound.title };
  return publicMetadata(`/quartiers/${page.place.slug}`, (m, locale) => {
    const place = placeName(page.place, locale);
    const own = (page.texts[locale] ?? editorialText(page.place.slug, locale))?.intro;
    return { title: fill(m.pages.neighbourhood.title, { place }), description: (own || fill(m.pages.neighbourhood.description, { place })).slice(0, 160) };
  });
}

export default async function Page({ params }: PageProps<"/quartiers/[slug]">) {
  await connection();
  const [{ slug }, locale] = await Promise.all([params, guestLocale()]);
  const page = await load(slug);
  if (!page) notFound();
  const m = siteMessages(locale);
  const t = m.pages.neighbourhood;
  const place = placeName(page.place, locale);
  // The team's own text for this language, else Sigma's editorial text (lib/site/neighbourhood-editorial.ts).
  const own = page.texts[locale] ?? editorialText(page.place.slug, locale);
  const orgId = await publicOrgId();
  const [cards, others] = await Promise.all([searchHome(orgId, page.place.slug, locale), neighbourhoods(orgId)]);
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <main className="gutter mx-auto max-w-[1180px] pb-24 pt-6" data-testid="neighbourhood-page">
        <div className="relative -mx-6 overflow-hidden bg-sand px-6 py-10 md:mx-0 md:rounded-xl md:px-12 md:py-14">
        <div aria-hidden className="sigma-pattern-ink pointer-events-none absolute -end-20 -top-20 size-96 rounded-full opacity-[0.18]" />
        <div className="relative">
        <nav aria-label={t.breadcrumb} className="mb-3 text-caption text-ink-muted">
          <Link href="/homes" className="underline-offset-2 hover:underline">
            {m.pages.listing.homes}
          </Link>
          <span aria-hidden className="mx-1.5">
            /
          </span>
          <span>{place}</span>
        </nav>
        <h1 className="font-display text-display md:text-[40px] md:leading-[46px] font-semibold" data-testid="neighbourhood-title">
          {fill(t.heading, { place })}
        </h1>
        <p className="mt-1 text-ink-muted">{placeTagline(page.place, locale)}</p>
        <div className="mt-6 max-w-[760px] space-y-4 leading-relaxed" data-testid="neighbourhood-text">
          <p className="text-body-l">{own?.intro || fill(t.intro, { place })}</p>
          {own?.body && paragraphs(own.body).map((p, i) => <p key={i}>{p}</p>)}
        </div>
        </div>
        </div>
        <section aria-labelledby="homes" className="mt-10">
          <h2 id="homes" className="title-rule mb-5 font-display text-title font-semibold">
            {fill(t.homes, { place })}
          </h2>
          {cards.length === 0 ? (
            <p className="text-ink-muted">{t.none}</p>
          ) : (
            <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map((c, i) => (
                <ListingCard key={c.id} card={c} variant="grid" loadingHint={i === 0 ? "lcp" : i < 3 ? "eager" : undefined} />
              ))}
            </div>
          )}
          <Link href={searchHref(page.place.slug, {})} className="mt-8 inline-flex h-12 items-center rounded-pill bg-brand px-7 font-semibold text-white shadow-e3 transition hover:bg-brand-strong">
            {fill(t.seeAll, { place })}
          </Link>
        </section>
        {others.length > 1 && (
          <section aria-labelledby="others" className="mt-12">
            <h2 id="others" className="mb-4 font-display text-title font-semibold">
              {t.others}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {others
                .filter((n) => n.slug !== page.place.slug)
                .map((n) => (
                  <li key={n.slug}>
                    <Link href={`/quartiers/${n.slug}`} className="inline-flex h-10 items-center rounded-pill bg-sand px-4 font-medium transition-colors hover:bg-sand-deep">
                      {placeName(n, locale)}
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        )}
      </main>
      <Footer />
      <MobileBottomNav active="explore" />
    </GuestShell>
  );
}
