import { Fragment } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { BAND_TITLE, PageBand } from "@/components/layout/PageBand";
import { ListingCard } from "@/components/listing/ListingCard";
import { inspiration, services } from "@/lib/content";
import { getHomeSections, getPublicServices, type HomeCategory } from "@/lib/data/repo";
import { siteMessages } from "@/lib/i18n/site";
import { guestLocale } from "@/lib/server/guest-locale";
import { CarouselSection } from "./CarouselSection";
import { ConciergeShowcase } from "./ConciergeShowcase";
import { Hero } from "./Hero";
import { InspirationGrid } from "./InspirationGrid";
import { Promise as SigmaPromise } from "./Promise";
import { DestinationTile, ServiceTile } from "./Tiles";

/** The home page and its category tabs, in the address's language (/fr, /es/homes, /ar/services…). */
export async function HomePage({ category }: { category: HomeCategory }) {
  const locale = await guestLocale();
  const m = siteMessages(locale);
  const showcase = category === "all" || category === "services";
  const [sections, catalogue] = await Promise.all([getHomeSections(category, locale), showcase ? getPublicServices(locale) : []]);
  // The first listing photos are the largest images above the fold (on phones the second one is often the LCP).
  const firstListings = sections.findIndex((s) => s.kind === "listings");
  const showcaseAfter = category === "services" ? 0 : firstListings >= 0 ? firstListings : sections.length - 1;
  return (
    <GuestShell locale={locale}>
      <Header variant="home" />
      {category !== "all" && <PageBand eyebrow={m.pages.hero.eyebrow} title={<h1 className={BAND_TITLE}>{m.ui.categories[category]}</h1>} lead={m.pages.hero.lead} />}
      <main className="gutter mx-auto max-w-[1760px] pb-12 pt-8">
        {category === "all" && <Hero m={m} services={catalogue} locale={locale} />}
        {sections.map((s, i) => (
          <Fragment key={s.title}>
            <CarouselSection title={s.title} href={s.kind === "listings" ? s.href : undefined} density={s.kind === "listings" ? "cards" : "tiles"}>
              {s.kind === "destinations" && s.places.map((p, k) => <DestinationTile key={p.slug} place={p} index={k} />)}
              {s.kind === "services" && services(locale).map((sv) => <ServiceTile key={sv.slug} service={sv} />)}
              {s.kind === "listings" &&
                s.cards.map((c, j) => (
                  <ListingCard key={c.id} card={c} loadingHint={i === firstListings && j < 2 ? "lcp" : i < 3 && j < 4 ? "eager" : undefined} />
                ))}
            </CarouselSection>
            {/* The concierge showcase: after the first row of homes on the home page, after the tiles on « Conciergerie ». */}
            {showcase && i === showcaseAfter && <ConciergeShowcase services={catalogue} t={m.pages.concierge} locale={locale} more={category === "all"} />}
          </Fragment>
        ))}
        {category === "all" && <SigmaPromise t={m.pages.promise} />}
      </main>
      <InspirationGrid tabs={inspiration(locale)} />
      <Footer />
      <MobileBottomNav active="explore" />
    </GuestShell>
  );
}
