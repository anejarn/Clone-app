import "server-only";
import { formatDate } from "@/lib/format";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { todayInTimeZone } from "@/lib/dates";
import { amountDueNow, bookingPlan, paidNet, type BookingPlan } from "@/lib/payments/amounts";
import type { PolicyKey, Tier } from "@/lib/payments/cancellation";
import { PaymentError } from "@/lib/payments";
import type { PaymentSettingsValues } from "@/lib/payments/settings";
import { toISODate } from "@/lib/search/params";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { PaymentPart, PaymentPurpose } from "@/lib/generated/prisma/enums";
import { DEFAULT_GUEST_LOCALE, matchLocale } from "@/lib/i18n/locales";
import { bookStayInTx, isOverlapViolation, quoteStay, type BookingInput, type PricedSnapshot } from "../bookings";
import { PUBLISHED } from "../catalog";
import { db } from "../db";
import { AppError } from "../errors";
import { resolveGuideLink } from "../guide/guest";
import { evaluatePromo, promoError } from "../promo";
import { myRequest } from "../resident/views";
import type { Authorized } from "../authz";
import { viewerOf } from "../syndic/coowner";
import { newReturnKey } from "./keys";
import { listingPaymentRule, paymentsAvailability } from "./settings";

/**
 * V2-1: starting a payment — a row PENDING, the provider's page, and the URL to send the payer's browser to. Every
 * amount is computed here, by the server (lib/payments/amounts.ts), never taken from the browser:
 * - a direct booking: the deposit or the whole stay (organization / home rule). When the organization requires payment
 *   for confirmation, the booking doesn't exist yet: the payment carries the stay asked and its price (`draft`) and the
 *   booking is created by its success (lib/server/payments/callback.ts); otherwise the booking is confirmed at once
 *   (as in V1) and its first payment asked right after;
 * - what is still due on a booking (the balance, from « Mes séjours » or the e-mailed link);
 * - a conciergerie request (confirmed, its price final) from the welcome guide; a resident's request (devis accepted).
 */

export interface CheckoutContext {
  /** Sigma's public origin (https://…), for the return and callback URLs. */
  baseUrl: string;
}

export interface CheckoutResult {
  paymentId: string;
  redirectUrl: string;
  /** The booking, when it was confirmed before payment. */
  bookingId: string | null;
}

/** The stay asked, its price snapshot and plan: what a payment carries until its success creates the booking. */
export interface BookingDraft {
  guestId: string;
  listingId: string;
  input: BookingInput;
  snapshot: PricedSnapshot;
  plan: BookingPlan;
  policy: PolicyKey;
  tiers: Tier[];
}

const OFF = () => new AppError(409, "PAYMENTS_OFF", "Le paiement en ligne n'est pas disponible.");
const notFound = () => new AppError(404, "NOT_FOUND", "Paiement introuvable.");

interface Launch {
  organizationId: string;
  purpose: PaymentPurpose;
  part?: PaymentPart | null;
  bookingId?: string | null;
  serviceRequestId?: string | null;
  residentRequestId?: string | null;
  draft?: BookingDraft | null;
  amountCents: number;
  payer: { id: string | null; email: string | null; name: string };
  locale: string;
  description: string;
  settings: PaymentSettingsValues;
}

async function launch(l: Launch, ctx: CheckoutContext): Promise<{ paymentId: string; redirectUrl: string }> {
  const { provider } = await paymentsAvailability(l.organizationId);
  if (!provider.configured) throw OFF();
  const { key, hash } = newReturnKey();
  const p = await db.payment.create({
    data: {
      organizationId: l.organizationId,
      purpose: l.purpose,
      part: l.part ?? null,
      bookingId: l.bookingId ?? null,
      serviceRequestId: l.serviceRequestId ?? null,
      residentRequestId: l.residentRequestId ?? null,
      draft: (l.draft ?? undefined) as unknown as Prisma.InputJsonObject | undefined,
      payerId: l.payer.id,
      payerEmail: l.payer.email,
      payerName: l.payer.name.slice(0, 200),
      locale: matchLocale(l.locale) ?? DEFAULT_GUEST_LOCALE,
      amountCents: l.amountCents,
      provider: provider.name,
      returnKeyHash: hash,
      expiresAt: new Date(Date.now() + l.settings.checkoutMinutes * 60_000),
    },
    select: { id: true },
  });
  const base = ctx.baseUrl.replace(/\/+$/, "");
  try {
    const created = await provider.createPayment({
      paymentId: p.id,
      amountCents: l.amountCents,
      currency: "MAD",
      description: l.description,
      locale: l.locale,
      payer: { email: l.payer.email, name: l.payer.name },
      returnUrl: `${base}/paiement/retour/${p.id}?k=${key}`,
      callbackUrl: `${base}/api/payments/callback/${provider.name}`,
      baseUrl: base,
    });
    await db.payment.update({ where: { id: p.id }, data: { providerRef: created.providerRef } });
    return { paymentId: p.id, redirectUrl: created.redirectUrl };
  } catch (e) {
    await db.payment.update({ where: { id: p.id }, data: { status: "FAILED", endedAt: new Date(), failureReason: `Prestataire : ${(e as Error).message}`.slice(0, 500) } });
    if (e instanceof PaymentError && (e.code === "NOT_CONFIGURED" || e.code === "NOT_IMPLEMENTED")) throw OFF();
    throw new AppError(502, "PROVIDER", "Le prestataire de paiement ne répond pas. Réessayez plus tard.");
  }
}

const stayLabel = (checkIn: string | Date, checkOut: string | Date) => `Séjour du ${formatDate(checkIn instanceof Date ? checkIn : new Date(`${checkIn}T00:00:00Z`))} au ${formatDate(checkOut instanceof Date ? checkOut : new Date(`${checkOut}T00:00:00Z`))}`;

/** The plan of a booking made now (what the tunnel shows, what the checkout asks). */
export function planFor(totalCents: number, mode: "DEPOSIT" | "FULL", settings: PaymentSettingsValues, checkIn: string, today: string): BookingPlan {
  return bookingPlan({ totalCents, mode, depositBps: settings.depositBps, balanceDueDays: settings.balanceDueDays, checkIn, today });
}

/** Saves a booking's plan (snapshots of the policy and its tiers). */
export async function savePlan(tx: Prisma.TransactionClient, organizationId: string, bookingId: string, plan: BookingPlan, policy: PolicyKey, tiers: Tier[]) {
  await tx.bookingPaymentPlan.create({
    data: {
      bookingId,
      organizationId,
      mode: plan.mode,
      totalCents: plan.totalCents,
      depositCents: plan.depositCents,
      balanceDueOn: plan.balanceDueOn ? new Date(`${plan.balanceDueOn}T00:00:00Z`) : null,
      cancellationPolicy: policy,
      cancellationTiers: tiers as unknown as Prisma.InputJsonArray,
    },
  });
}

/**
 * The booking tunnel's payment step: the guest (signed in) pays the deposit or the whole stay. Returns where to send the
 * browser (the provider's page).
 */
export async function startBookingCheckout(organizationId: string, guest: { id: string; email: string; name: string }, input: BookingInput, ctx: CheckoutContext): Promise<CheckoutResult> {
  const listing = await db.listing.findFirst({
    where: { id: input.listingId, organizationId, ...PUBLISHED },
    select: { id: true, ownerId: true, paymentMode: true, cancellationPolicy: true, place: { select: { timezone: true } } },
  });
  if (!listing) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
  if (listing.ownerId === guest.id) throw new AppError(403, "OWN_LISTING", "Vous ne pouvez pas réserver votre propre logement.");
  const rule = await listingPaymentRule(organizationId, listing);
  if (rule.mode === "NONE") throw OFF();
  const mode = rule.mode;
  const settings = rule.settings;
  const tiers = settings.cancellationTiers[rule.policy];
  const today = toISODate(todayInTimeZone(listing.place.timezone));

  if (!settings.requireForConfirmation) {
    // Confirmed at once, as in V1; the first payment is asked right after.
    let bookingId: string;
    try {
      bookingId = await db.$transaction(async (tx) => {
        const b = await bookStayInTx(tx, organizationId, guest.id, input);
        await savePlan(tx, organizationId, b.id, planFor(b.totalCents!, mode, settings, input.checkIn, today), rule.policy, tiers);
        return b.id;
      });
    } catch (e) {
      if (isOverlapViolation(e)) throw new AppError(409, "UNAVAILABLE", "Ces dates ne sont plus disponibles.");
      throw e;
    }
    const r = await startBookingDue(organizationId, { id: guest.id }, bookingId, ctx);
    return { ...r, bookingId };
  }

  const q = await quoteStay(organizationId, input.listingId, input);
  if (!q.available) throw new AppError(409, "UNAVAILABLE", "Ces dates ne sont plus disponibles.");
  let promo: PricedSnapshot["promo"] = null;
  if (input.promoCode?.trim()) {
    const e = await evaluatePromo(db, organizationId, input.promoCode, { listingId: input.listingId, nights: q.nights, stayCents: q.stayCents, guestId: guest.id, today: toISODate(todayInTimeZone(MARRAKECH_TIMEZONE)) });
    if (!e.ok) throw promoError(e.reason);
    promo = { id: e.promoCodeId, code: e.code, discountCents: e.discountCents };
  }
  const totalCents = q.totalCents - (promo?.discountCents ?? 0);
  if (totalCents <= 0) throw new AppError(422, "PROMO_FREE_STAY", "Ce code promo ne peut pas s'appliquer à ce séjour.");
  const plan = planFor(totalCents, mode, settings, input.checkIn, today);
  const draft: BookingDraft = {
    guestId: guest.id,
    listingId: input.listingId,
    input: { ...input, promoCode: promo?.code ?? null },
    snapshot: { nightlyCents: q.nightlyCents, cleaningFeeCents: q.cleaningFeeCents, serviceFeeCents: q.serviceFeeCents, totalCents, promo },
    plan,
    policy: rule.policy,
    tiers,
  };
  const r = await launch(
    {
      organizationId,
      purpose: "BOOKING",
      part: plan.mode === "FULL" ? "FULL" : "DEPOSIT",
      draft,
      amountCents: plan.depositCents,
      payer: { id: guest.id, email: guest.email, name: guest.name },
      locale: input.locale ?? DEFAULT_GUEST_LOCALE,
      description: stayLabel(input.checkIn, input.checkOut),
      settings,
    },
    ctx,
  );
  return { ...r, bookingId: null };
}

/**
 * What is due now on a confirmed direct booking (the deposit if nothing was paid, else the balance). `payer.id`: the
 * guest's account (it must be the booking's); null for the e-mailed balance link (checked by the caller).
 */
export async function startBookingDue(organizationId: string, payer: { id: string | null }, bookingId: string, ctx: CheckoutContext): Promise<{ paymentId: string; redirectUrl: string }> {
  const b = await db.booking.findFirst({
    where: { id: bookingId, organizationId },
    select: {
      id: true,
      status: true,
      source: true,
      guestId: true,
      guestEmail: true,
      guestName: true,
      guestLocale: true,
      checkIn: true,
      checkOut: true,
      guest: { select: { email: true, name: true } },
      paymentPlan: true,
      payments: { select: { status: true, amountCents: true, refundedCents: true } },
      listing: { select: { place: { select: { timezone: true } } } },
    },
  });
  if (!b || (payer.id !== null && b.guestId !== payer.id)) throw new AppError(404, "NOT_FOUND", "Réservation introuvable.");
  if (b.status !== "CONFIRMED" || b.source !== "DIRECT" || !b.paymentPlan) throw new AppError(409, "NOTHING_DUE", "Rien à payer en ligne pour ce séjour.");
  const { settings, provider } = await paymentsAvailability(organizationId);
  if (!provider.configured || !settings.enabled) throw OFF();
  const today = toISODate(todayInTimeZone(b.listing.place.timezone));
  const plan = b.paymentPlan;
  const due = amountDueNow({ mode: plan.mode, totalCents: plan.totalCents, depositCents: plan.depositCents, balanceDueOn: plan.balanceDueOn ? toISODate(plan.balanceDueOn) : null }, paidNet(b.payments), today);
  if (!due) throw new AppError(409, "NOTHING_DUE", "Rien à payer en ligne pour ce séjour.");
  return launch(
    {
      organizationId,
      purpose: "BOOKING",
      part: due.part,
      bookingId: b.id,
      amountCents: due.amountCents,
      payer: { id: b.guestId, email: b.guest?.email ?? b.guestEmail, name: b.guest?.name ?? b.guestName ?? "" },
      locale: b.guestLocale ?? DEFAULT_GUEST_LOCALE,
      description: stayLabel(b.checkIn, b.checkOut),
      settings,
    },
    ctx,
  );
}

/** A conciergerie request paid from the welcome guide (no account: the guide link is the key). */
export async function startServiceCheckout(token: string, requestId: string, ctx: CheckoutContext & { client?: string }): Promise<{ paymentId: string; redirectUrl: string }> {
  const resolved = await resolveGuideLink(token, new Date(), ctx.client);
  if (!resolved) throw notFound();
  const organizationId = resolved.link.organizationId;
  const r = await db.serviceRequest.findFirst({
    where: { id: requestId, organizationId, bookingId: resolved.booking.id },
    select: { id: true, status: true, saleTotalCents: true, paidAt: true, titleSnapshot: true, serviceDate: true, guestLocale: true, booking: { select: { guestEmail: true, guestName: true, guest: { select: { id: true, email: true, name: true } } } } },
  });
  if (!r) throw notFound();
  const { settings, provider } = await paymentsAvailability(organizationId);
  if (!provider.configured || !settings.enabled || !settings.servicesEnabled) throw OFF();
  if (!(r.status === "CONFIRMED" || r.status === "DONE") || r.saleTotalCents === null || r.saleTotalCents <= 0) throw new AppError(409, "NOT_PAYABLE", "Cette demande ne se paie pas encore en ligne : son prix doit d'abord être confirmé.");
  if (r.paidAt) throw new AppError(409, "ALREADY_PAID", "Le paiement de cette demande est déjà enregistré.");
  return launch(
    {
      organizationId,
      purpose: "SERVICE",
      serviceRequestId: r.id,
      amountCents: r.saleTotalCents,
      payer: { id: r.booking.guest?.id ?? null, email: r.booking.guest?.email ?? r.booking.guestEmail, name: r.booking.guest?.name ?? r.booking.guestName ?? "" },
      locale: r.guestLocale,
      description: `${r.titleSnapshot} du ${formatDate(r.serviceDate)}`.slice(0, 160),
      settings,
    },
    ctx,
  );
}

/** A resident's request paid from the copropriétaires' portal (devis accepted, or the catalogue's price). */
export async function startResidentCheckout(access: Authorized, coproprieteId: string, requestId: string, ctx: CheckoutContext): Promise<{ paymentId: string; redirectUrl: string }> {
  const r = await myRequest(viewerOf(access), coproprieteId, requestId);
  if (!r) throw notFound();
  const { organizationId } = access;
  const { settings, provider } = await paymentsAvailability(organizationId);
  if (!provider.configured || !settings.enabled || !settings.residentEnabled) throw OFF();
  const row = await db.residentRequest.findFirst({ where: { id: r.id, organizationId }, select: { id: true, status: true, saleTotalCents: true, paidAt: true, title: true, locale: true } });
  if (!row) throw notFound();
  if (!["ACCEPTED", "SCHEDULED", "DONE"].includes(row.status) || row.saleTotalCents === null || row.saleTotalCents <= 0) throw new AppError(409, "NOT_PAYABLE", "Cette demande ne se paie pas encore en ligne : son prix doit d'abord être confirmé.");
  if (row.paidAt) throw new AppError(409, "ALREADY_PAID", "Le paiement de cette demande est déjà enregistré.");
  return launch(
    {
      organizationId,
      purpose: "RESIDENT",
      residentRequestId: row.id,
      amountCents: row.saleTotalCents,
      payer: { id: access.user.id, email: access.user.email, name: access.user.name },
      locale: row.locale,
      description: row.title.slice(0, 160),
      settings,
    },
    ctx,
  );
}
