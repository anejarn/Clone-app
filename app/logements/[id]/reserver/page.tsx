import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { formatDate, formatPrice } from "@/lib/format";
import { isWellFormedId } from "@/lib/ids";
import { formatEur, staySummary } from "@/lib/listing/stay";
import { getCurrentUser } from "@/lib/server/auth";
import { quoteStay, stayInputSchema, type Quote } from "@/lib/server/bookings";
import { listingHref } from "@/lib/server/cards";
import { AppError } from "@/lib/server/errors";
import { listingPage } from "@/lib/server/listing-page";
import { publicOrgId } from "@/lib/server/org";
import { fromISODate, guestsSummary, toSearchParams } from "@/lib/search/params";
import { ConfirmRequest } from "./ConfirmRequest";

export const metadata: Metadata = { title: "Demande de réservation", robots: { index: false, follow: false } };

/**
 * The direct booking request (V2-3, brought forward; no payment until V2-1): the stay chosen on /logements/[id],
 * checked and priced again by the server (quoteStay), then sent by the guest to POST /api/bookings, the site's
 * existing direct booking. A visitor without an account signs in first and comes back here.
 */
export const instant = false;

export default async function Page({ params, searchParams }: PageProps<"/logements/[id]/reserver">) {
  await connection();
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  if (!isWellFormedId(id)) notFound();
  const sp = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/logements/${id}/reserver?${sp.toString()}`)}`);

  const orgId = await publicOrgId();
  const l = await listingPage(orgId, id);
  if (!l) notFound();
  const num = (k: string) => (sp.get(k) && /^\d{1,2}$/.test(sp.get(k)!) ? Number(sp.get(k)) : undefined);
  const back = listingHref(id, {
    checkin: sp.get("checkin") ?? undefined,
    checkout: sp.get("checkout") ?? undefined,
    adults: num("adults"),
    children: num("children"),
    infants: num("infants"),
    pets: num("pets"),
  });
  const parsed = stayInputSchema.safeParse({
    checkIn: sp.get("checkin"),
    checkOut: sp.get("checkout"),
    adults: sp.get("adults") ?? 1,
    children: sp.get("children") ?? 0,
    infants: sp.get("infants") ?? 0,
    pets: sp.get("pets") ?? 0,
  });

  let quote: Quote | null = null;
  let problem: string | null = parsed.success ? null : "Choisissez vos dates et vos voyageurs sur la page du logement.";
  if (parsed.success) {
    try {
      quote = await quoteStay(orgId, id, parsed.data);
      if (!quote.available) problem = "Ces dates ne sont plus disponibles.";
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      problem = e.message;
    }
  }

  return (
    <>
      <Header variant="compact" />
      <main className="gutter mx-auto min-h-[60vh] max-w-[960px] pb-16 pt-8" data-testid="booking-request">
        <Link href={back} className="text-caption font-semibold underline underline-offset-2">
          Revenir au logement
        </Link>
        <h1 className="mb-8 mt-3 text-display font-semibold">Demande de réservation</h1>
        <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_340px]">
          <div>
            {problem || !quote || !parsed.success ? (
              <div role="alert" className="rounded-lg border border-error/40 bg-surface-2 p-5">
                <p className="font-semibold">Cette demande ne peut pas être envoyée</p>
                <p className="mt-1 text-ink-muted">{problem}</p>
                <Link href={back} className="mt-4 inline-flex h-11 items-center rounded-sm border border-ink px-5 font-semibold">
                  Choisir d&apos;autres dates
                </Link>
              </div>
            ) : (
              <Request l={l} quote={quote} input={parsed.data} />
            )}
          </div>
          <aside className="h-fit overflow-hidden rounded-lg border border-line">
            {l.photos[0] && (
              <div className="relative aspect-[4/3] bg-line-soft">
                <Image src={l.photos[0].url} alt="" fill sizes="340px" className="object-cover" />
              </div>
            )}
            <div className="p-4">
              <p className="font-semibold">{l.title}</p>
              <p className="text-caption text-ink-muted">{l.place.name}, Marrakech</p>
            </div>
          </aside>
        </div>
      </main>
      <Footer />
    </>
  );
}

function Request({ l, quote, input }: { l: NonNullable<Awaited<ReturnType<typeof listingPage>>>; quote: Quote; input: ReturnType<typeof stayInputSchema.parse> }) {
  const s = staySummary({
    listingId: l.id,
    checkIn: quote.checkIn,
    checkOut: quote.checkOut,
    nightPrices: quote.nightPrices,
    cleaningFeeCents: quote.cleaningFeeCents,
    guests: input,
    tax: l.tax,
    eurRateMicros: l.eurRateMicros,
  });
  const n = `${s.nights} nuit${s.nights > 1 ? "s" : ""}`;
  return (
    <div className="space-y-8">
      <section aria-labelledby="trip">
        <h2 id="trip" className="mb-3 text-title-s font-semibold">
          Votre séjour
        </h2>
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="font-semibold">Dates</dt>
            <dd className="text-ink-muted">
              Du {formatDate(fromISODate(quote.checkIn))} au {formatDate(fromISODate(quote.checkOut))} ({n})
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Voyageurs</dt>
            <dd className="text-ink-muted">{guestsSummary(input)}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="price">
        <h2 id="price" className="mb-3 text-title-s font-semibold">
          Détail du prix
        </h2>
        <dl className="space-y-2" data-testid="request-breakdown">
          <Line label={s.uniformNightlyCents !== null ? `${formatPrice(s.uniformNightlyCents)} × ${n}` : `${n} (en moyenne ${formatPrice(s.averageNightlyCents)})`} cents={s.stayCents} />
          {s.cleaningFeeCents > 0 && <Line label="Ménage de fin de séjour" cents={s.cleaningFeeCents} />}
          <Line label="Total du séjour" cents={s.totalCents} strong testId="request-total" />
          {s.touristTaxCents !== null && <Line label="Taxe de séjour (estimation, en plus du séjour)" cents={s.touristTaxCents} />}
        </dl>
        {s.grandTotalEurCents !== null && <p className="mt-2 text-caption text-ink-muted">Soit environ {formatEur(s.grandTotalEurCents)} taxe comprise, à titre indicatif.</p>}
      </section>
      <section aria-labelledby="terms" className="space-y-2 text-ink-muted">
        <h2 id="terms" className="text-title-s font-semibold text-ink">
          Avant d&apos;envoyer
        </h2>
        <p>Aucun paiement n&apos;est demandé en ligne. Les dates vous sont réservées dès l&apos;envoi de la demande.</p>
        <p>Annulation gratuite depuis « Mes séjours » jusqu&apos;à la veille de l&apos;arrivée.</p>
      </section>
      <ConfirmRequest
        input={{ listingId: l.id, checkIn: quote.checkIn, checkOut: quote.checkOut, adults: input.adults, children: input.children, infants: input.infants, pets: input.pets }}
        changeHref={`/logements/${encodeURIComponent(l.id)}?${toSearchParams({ checkin: quote.checkIn, checkout: quote.checkOut }).toString()}#disponibilites`}
      />
    </div>
  );
}

function Line({ label, cents, strong, testId }: { label: string; cents: number; strong?: boolean; testId?: string }) {
  return (
    <div className={strong ? "flex justify-between gap-4 border-t border-line pt-2 font-semibold" : "flex justify-between gap-4"}>
      <dt>{label}</dt>
      <dd className="tabular-nums" data-testid={testId}>
        {formatPrice(cents)}
      </dd>
    </div>
  );
}
