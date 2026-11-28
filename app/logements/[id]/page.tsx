import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, type ReactNode } from "react";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { NeighbourhoodMap } from "@/components/listing/NeighbourhoodMap";
import { PhotoGallery } from "@/components/listing/PhotoGallery";
import { SaveButton } from "@/components/listing/SaveButton";
import { StayPlanner } from "@/components/listing/StayPlanner";
import { formatDate, formatRating, pluralize } from "@/lib/format";
import { isWellFormedId } from "@/lib/ids";
import { MIN_REVIEWS_FOR_RATING, PROPERTY_TYPE_LABEL } from "@/lib/labels";
import { FEATURED_BADGE, searchHref } from "@/lib/server/cards";
import { listingPage, type ListingPage } from "@/lib/server/listing-page";
import { publicOrgId } from "@/lib/server/org";
import { parseSearchQuery } from "@/lib/search/params";

/**
 * A home's public page (V2-3, brought forward for V1): photos, facts, description, amenities, rules, cancellation,
 * neighbourhood, the site's reviews, and the central calendar with its prices, into the direct booking request.
 * Only a published home of the public organization opens (proxy.ts answers a real 404 otherwise; checked again
 * here). What it may show: lib/server/listing-page.ts — never the address, exact location, owner, codes or notes.
 * Prices and availability are read at request time (today in Marrakech, the latest bookings), so no Suspense shell.
 */
export const instant = false;

const load = cache(async (id: string): Promise<ListingPage | null> => (isWellFormedId(id) ? listingPage(await publicOrgId(), id) : null));

export async function generateMetadata({ params }: PageProps<"/logements/[id]">): Promise<Metadata> {
  await connection();
  const l = await load((await params).id);
  if (!l) return { title: "Logement introuvable" };
  return { title: `${l.title} · ${l.place.name}`, description: l.description.slice(0, 160) };
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export default async function Page({ params, searchParams }: PageProps<"/logements/[id]">) {
  await connection();
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  const l = await load(id);
  if (!l) notFound();
  const q = parseSearchQuery(raw);
  const type = l.propertyType ? PROPERTY_TYPE_LABEL[l.propertyType] : "Logement";
  const hasRating = l.reviewCount >= MIN_REVIEWS_FOR_RATING && l.ratingAvg !== null;
  const rules = l.houseRules
    .split("\n")
    .map((r) => r.trim())
    .filter(Boolean);
  const groups = Map.groupBy(l.amenities, (a) => a.group);

  return (
    <>
      <Header variant="compact" />
      <main className="gutter mx-auto max-w-[1180px] pb-24 pt-6" data-testid="listing-page">
        <nav aria-label="Fil d'Ariane" className="mb-3 text-caption text-ink-muted">
          <Link href="/homes" className="underline-offset-2 hover:underline">
            Logements
          </Link>
          <span aria-hidden className="mx-1.5">
            /
          </span>
          <Link href={searchHref(l.place.slug, {})} className="underline-offset-2 hover:underline">
            {l.place.name}
          </Link>
        </nav>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-display font-semibold" data-testid="listing-title">
              {l.title}
            </h1>
            <p className="mt-1 text-ink-muted">
              {type} · {l.place.name}, Marrakech ·{" "}
              {hasRating ? (
                <>
                  <span className="sr-only">Note moyenne : </span>
                  {formatRating(l.ratingAvg!)} / 5 ({pluralize(l.reviewCount, "avis", "avis")})
                </>
              ) : (
                "Note à venir"
              )}
              {l.isGuestFavorite && <span className="ml-2 rounded-full bg-brand-tint px-2.5 py-0.5 text-caption font-semibold text-brand-deep">{FEATURED_BADGE}</span>}
            </p>
          </div>
          <div className="relative size-14 shrink-0 rounded-full bg-surface-2">
            <SaveButton id={l.id} label={l.title} />
          </div>
        </div>

        <PhotoGallery photos={l.photos} title={l.title} />

        <div className="mt-10 max-w-[760px] space-y-10">
          <section aria-labelledby="facts">
            <h2 id="facts" className="sr-only">
              En bref
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="listing-facts">
              <Fact value={l.maxGuests} label={pluralize(l.maxGuests, "voyageur", "voyageurs")} />
              <Fact value={l.bedrooms} label={pluralize(l.bedrooms, "chambre", "chambres")} />
              <Fact value={l.beds} label={pluralize(l.beds, "lit", "lits")} />
              <Fact value={l.bathrooms} label={pluralize(l.bathrooms, "salle de bain", "salles de bain")} />
            </ul>
          </section>

          <section aria-labelledby="about">
            <h2 id="about" className="mb-3 text-title-s font-semibold">
              Le logement
            </h2>
            <p className="whitespace-pre-line leading-relaxed">{l.description}</p>
          </section>

          {l.amenities.length > 0 && (
            <section aria-labelledby="amenities">
              <h2 id="amenities" className="mb-4 text-title-s font-semibold">
                Équipements
              </h2>
              <div className="grid gap-6 sm:grid-cols-2">
                {[...groups].map(([group, items]) => (
                  <div key={group}>
                    <h3 className="mb-2 font-semibold">{group}</h3>
                    <ul className="space-y-1.5">
                      {items.map((a) => (
                        <li key={a.id} className="flex items-center gap-2">
                          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-brand" />
                          {a.label}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="rules">
            <h2 id="rules" className="mb-3 text-title-s font-semibold">
              Règlement et conditions
            </h2>
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              <Term label="Arrivée">À partir de {hhmm(l.checkInMinutes)}</Term>
              <Term label="Départ">Avant {hhmm(l.checkOutMinutes)}</Term>
              <Term label="Séjour minimum">{pluralize(l.minNights, "nuit", "nuits")} (plus lors de certaines périodes, indiqué au calendrier)</Term>
              <Term label="Animaux">{l.petsAllowed ? "Acceptés" : "Non acceptés"}</Term>
              <Term label="Annulation">Gratuite depuis « Mes séjours » jusqu&apos;à la veille de l&apos;arrivée.</Term>
            </dl>
            {rules.length > 0 && (
              <>
                <h3 className="mb-2 mt-5 font-semibold">Règlement intérieur</h3>
                <ul className="list-disc space-y-1 pl-5" data-testid="house-rules">
                  {rules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section aria-labelledby="where">
            <h2 id="where" className="mb-3 text-title-s font-semibold">
              Le quartier : {l.place.name}
            </h2>
            {l.place.tagline && <p className="mb-4 text-ink-muted">{l.place.tagline}</p>}
            <NeighbourhoodMap place={l.place} />
          </section>

          <Reviews l={l} hasRating={hasRating} />
        </div>

        <section aria-labelledby="availability" className="mt-12 border-t border-line pt-10" id="disponibilites">
          <h2 id="availability" className="mb-4 text-title-s font-semibold">
            Disponibilités et prix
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
            initial={{ checkin: q.checkin, checkout: q.checkout, guests: { adults: q.adults, children: q.children, infants: q.infants, pets: q.pets } }}
          />
        </section>
      </main>
      <Footer />
      <MobileBottomNav active="explore" />
    </>
  );
}

function Fact({ value, label }: { value: number; label: string }) {
  return (
    <li className="rounded-lg border border-line px-4 py-3">
      <span className="block text-title-s font-semibold text-brand-deep">{value}</span>
      <span className="text-caption text-ink-muted">{label.replace(/^\d+\s/, "")}</span>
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

function Reviews({ l, hasRating }: { l: ListingPage; hasRating: boolean }) {
  return (
    <section aria-labelledby="reviews" data-testid="listing-reviews">
      <h2 id="reviews" className="mb-4 text-title-s font-semibold">
        {hasRating ? `Avis des voyageurs · ${formatRating(l.ratingAvg!)} / 5` : "Avis des voyageurs"}
      </h2>
      {l.reviews.length === 0 ? (
        <p className="text-ink-muted">Pas encore d&apos;avis publié pour ce logement.</p>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2">
          {l.reviews.map((r) => (
            <li key={r.id} className="rounded-lg bg-surface-2 p-4">
              <p className="font-semibold">
                {r.author?.name.split(" ")[0] ?? "Voyageur"} <span className="font-normal text-ink-muted">· {formatDate(r.createdAt)}</span>
              </p>
              <p className="text-caption text-brand-deep">
                <span className="sr-only">Note : </span>
                {r.rating} / 5
              </p>
              <p className="mt-2 whitespace-pre-line">{r.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
