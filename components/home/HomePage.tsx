import { GuestShell } from "@/components/i18n/GuestShell";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { ListingCard } from "@/components/listing/ListingCard";
import { inspiration, services } from "@/lib/content";
import { getHomeSections, type HomeCategory } from "@/lib/data/repo";
import { siteMessages } from "@/lib/i18n/site";
import { guestLocale } from "@/lib/server/guest-locale";
import { CarouselSection } from "./CarouselSection";
import { InspirationGrid } from "./InspirationGrid";
import { DestinationTile, ServiceTile } from "./Tiles";

/** The home page and its category tabs, in the address's language (/fr, /es/homes, /ar/services…). */
export async function HomePage({ category }: { category: HomeCategory }) {
  const locale = await guestLocale();
  const m = siteMessages(locale);
  const sections = await getHomeSections(category, locale);
  // The first listing photos are the largest images above the fold (on phones the second one is often the LCP).
  const firstListings = sections.findIndex((s) => s.kind === "listings");
  return (
    <GuestShell locale={locale}>
      <Header variant="home" />
      <main className="gutter mx-auto max-w-[1760px] pb-12 pt-8">
        <h1 className="sr-only">{m.pages.meta.homeHeading}</h1>
        {sections.map((s, i) => (
          <CarouselSection key={s.title} title={s.title} href={s.kind === "listings" ? s.href : undefined} density={s.kind === "listings" ? "cards" : "tiles"}>
            {s.kind === "destinations" && s.places.map((p) => <DestinationTile key={p.slug} place={p} />)}
            {s.kind === "services" && services(locale).map((sv) => <ServiceTile key={sv.slug} service={sv} />)}
            {s.kind === "listings" &&
              s.cards.map((c, j) => (
                <ListingCard key={c.id} card={c} loadingHint={i === firstListings && j < 2 ? "lcp" : i < 3 && j < 4 ? "eager" : undefined} />
              ))}
          </CarouselSection>
        ))}
      </main>
      <InspirationGrid tabs={inspiration(locale)} />
      <Footer />
      <MobileBottomNav active="explore" />
    </GuestShell>
  );
}
