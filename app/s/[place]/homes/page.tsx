import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { guestsText } from "@/components/search/summary";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { ListingCard } from "@/components/listing/ListingCard";
import { cn } from "@/lib/cn";
import { fill, guestNumber, plural } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { SERVICE_FEE_RATE } from "@/lib/pricing";
import { searchHomes } from "@/lib/server/catalog";
import { guestLocale } from "@/lib/server/guest-locale";
import { publicMetadata } from "@/lib/server/guest-metadata";
import { publicOrgId } from "@/lib/server/org";
import { parseSearchQuery, toSearchParams, type SearchQuery } from "@/lib/search/params";

/** In the address's language (proxy.ts) and on today's availability: rendered at request time. */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/s/[place]/homes">): Promise<Metadata> {
  const { place } = await params;
  // One address per neighbourhood and language; the query (dates, guests, page) is not a page of its own.
  return publicMetadata(`/s/${encodeURIComponent(decodeURIComponent(place))}/homes`, (m) => ({ title: m.pages.search.title }));
}

/** "1 logement", "20 logements", then "Plus de 110 logements" for 111 to 120: always strictly fewer than n. */
function countLabel(n: number, t: SiteMessages["pages"]["search"], locale: GuestLocale): string {
  if (n <= 20) return plural(t.homes, n, locale);
  return fill(t.moreThan, { n: guestNumber(Math.floor((n - 1) / 10) * 10, locale) });
}

export default async function Page(props: PageProps<"/s/[place]/homes">) {
  const locale = await guestLocale();
  return (
    <GuestShell locale={locale}>
      <Suspense fallback={<ResultsSkeleton />}>
        <Results {...props} locale={locale} />
      </Suspense>
      <Footer />
      <MobileBottomNav active="explore" />
    </GuestShell>
  );
}

async function Results({ params, searchParams, locale }: PageProps<"/s/[place]/homes"> & { locale: GuestLocale }) {
  const [{ place: segment }, raw] = await Promise.all([params, searchParams]);
  const q = parseSearchQuery(raw);
  const m = siteMessages(locale);
  const t = m.pages.search;
  // Availability depends on today in Marrakech (minimum notice of each home, lot 7): computed at request time.
  await connection();
  const result = await searchHomes(await publicOrgId(), segment, q, q.page, locale);
  const guests = guestsText(q, m.ui.counts, locale);
  const n = result.total;

  return (
    <>
      <Header
        variant="compact"
        initial={{
          where: result.label,
          placeSlug: result.place?.slug,
          checkin: q.checkin,
          checkout: q.checkout,
          guests: { adults: q.adults, children: q.children, infants: q.infants, pets: q.pets },
        }}
      />
      <main className="gutter mx-auto max-w-[1760px] pb-16 pt-6">
        <h1 className="title-rule mb-1 font-display text-title font-semibold">{n === 0 ? t.none : [countLabel(n, t, locale), result.label].filter(Boolean).join(" · ")}</h1>
        <p className="mb-6 text-ink-muted">
          {[
            result.nights ? plural(m.ui.counts.nights, result.nights, locale) : t.noDates,
            guests || null,
            // Cards show the stay's total with dates (lib/pricing.ts), the nightly price alone without.
            result.nights ? (SERVICE_FEE_RATE > 0 ? t.totalPriceWithFee : t.totalPrice) : t.nightlyPrice,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {n === 0 ? (
          <div className="max-w-md rounded-xl bg-sand p-8">
            <p className="font-display text-title font-semibold">{t.emptyTitle}</p>
            <p className="mt-2 text-ink-muted">{result.place ? t.emptyInPlace : t.emptyElsewhere}</p>
          </div>
        ) : (
          <>
            <h2 className="sr-only">{t.homesHeading}</h2>
            <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {result.cards.map((c, i) => (
                <ListingCard key={c.id} card={c} variant="grid" loadingHint={i === 0 ? "lcp" : i < 4 ? "eager" : undefined} />
              ))}
            </div>
            <Pagination segment={segment} q={q} page={result.page} pageCount={result.pageCount} label={t.pagination} />
          </>
        )}
      </main>
    </>
  );
}

function Pagination({ segment, q, page, pageCount, label }: { segment: string; q: SearchQuery; page: number; pageCount: number; label: string }) {
  if (pageCount <= 1) return null;
  const href = (p: number) => {
    const qs = toSearchParams({ ...q, page: p }).toString();
    return `/s/${segment}/homes${qs ? `?${qs}` : ""}`;
  };
  return (
    <nav aria-label={label} className="mt-12 flex items-center justify-center gap-2">
      {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
        <Link
          key={p}
          href={href(p)}
          aria-current={p === page ? "page" : undefined}
          className={cn("grid size-8 place-items-center rounded-full font-medium", p === page ? "bg-brand text-white" : "hover:bg-surface-3")}
        >
          {p}
        </Link>
      ))}
    </nav>
  );
}

function ResultsSkeleton() {
  return (
    <>
      <Header variant="compact" />
      <main className="gutter mx-auto max-w-[1760px] pb-16 pt-6" aria-busy>
        <div className="mb-8 h-6 w-64 animate-pulse rounded bg-line-soft" />
        <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}>
              <div className="aspect-[20/19] animate-pulse rounded-lg bg-line-soft" />
              <div className="mt-3 h-4 w-3/4 animate-pulse rounded bg-line-soft" />
              <div className="mt-2 h-4 w-1/2 animate-pulse rounded bg-line-soft" />
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
