import "server-only";
import { formatDate } from "@/lib/format";
import { guestMad } from "@/lib/i18n/format";
import { DEFAULT_GUEST_LOCALE, matchLocale, type GuestLocale } from "@/lib/i18n/locales";
import { fill, messages } from "@/lib/i18n/messages";
import { pickTranslated } from "@/lib/i18n/localized";
import { publicOriginFromEnv } from "@/lib/messaging/auto";
import { notifier, type Notifier } from "@/lib/notifications";
import { renderReceiptPdf, type ReceiptData } from "@/lib/payments/receipt-pdf";
import { db } from "../db";
import { runInOrganization } from "../db-scope";
import { balanceLinkSignature } from "./keys";

/**
 * V2-1: the payer's e-mails through the existing notifier (lib/notifications: Brevo when configured, otherwise nothing
 * is sent), in the payer's language (payments.locale): the receipt with its PDF, a refund, a booking that could not be
 * confirmed (dates taken while paying, refunded), the balance link. Never throws: an e-mail never undoes a payment.
 */

const PART_OF = (p: string | null) => (p === "DEPOSIT" || p === "BALANCE" || p === "FULL" ? p : null);

export function receiptNumber(prefix: string, n: number): string {
  return `${prefix}${String(n).padStart(6, "0")}`;
}

const paymentSelect = {
  id: true,
  organizationId: true,
  purpose: true,
  part: true,
  status: true,
  amountCents: true,
  refundedCents: true,
  methodLabel: true,
  providerRef: true,
  paidAt: true,
  receiptNumber: true,
  payerName: true,
  payerEmail: true,
  locale: true,
  draft: true,
  booking: { select: { checkIn: true, checkOut: true, listing: { select: { title: true, titleTranslations: true } } } },
  serviceRequest: { select: { titleSnapshot: true } },
  residentRequest: { select: { title: true } },
  refunds: { where: { status: "SUCCEEDED" as const }, select: { amountCents: true, completedAt: true }, orderBy: { completedAt: "asc" as const } },
  organization: { select: { name: true, legalName: true, legalAddress: true, ice: true, rcNumber: true, taxIdNumber: true, paymentSettings: { select: { receiptPrefix: true } } } },
};

async function loadPayment(paymentId: string) {
  return db.payment.findUnique({ where: { id: paymentId }, select: paymentSelect });
}
type Loaded = NonNullable<Awaited<ReturnType<typeof loadPayment>>>;

function localeOf(p: Loaded): GuestLocale {
  return matchLocale(p.locale) ?? DEFAULT_GUEST_LOCALE;
}

/** « séjour du 12/01/2027 au 15/01/2027 à Riad … », the request's title… in the payer's language. */
function purposeText(p: Loaded, locale: GuestLocale): string {
  const m = messages(locale).payments.purpose;
  if (p.purpose === "SERVICE") return fill(m.SERVICE, { title: p.serviceRequest?.titleSnapshot ?? "" });
  if (p.purpose === "RESIDENT") return fill(m.RESIDENT, { title: p.residentRequest?.title ?? "" });
  if (p.booking) return fill(m.BOOKING, { from: formatDate(p.booking.checkIn), to: formatDate(p.booking.checkOut), listing: pickTranslated(p.booking.listing.title, p.booking.listing.titleTranslations, locale).text });
  const d = p.draft as { input?: { checkIn?: string; checkOut?: string } } | null;
  return fill(m.BOOKING, { from: d?.input?.checkIn ? formatDate(new Date(`${d.input.checkIn}T00:00:00Z`)) : "", to: d?.input?.checkOut ? formatDate(new Date(`${d.input.checkOut}T00:00:00Z`)) : "", listing: "" }).replace(/\s+(à|at|en|presso|in|في)\s*$/, "");
}

const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? "";

/** The receipt's data and PDF (null until the payment succeeded). */
export async function receiptPdf(paymentId: string, at = new Date()): Promise<{ bytes: Uint8Array; filename: string } | null> {
  const p = await loadPayment(paymentId);
  if (!p || p.status !== "SUCCEEDED" || !p.receiptNumber || !p.paidAt) return null;
  const locale = localeOf(p);
  // Arabic can't be printed with the standard fonts: its receipt is in French (lib/payments/receipt-pdf.ts).
  const labels = messages(locale === "ar" ? "fr" : locale).payments.pdf;
  const number = receiptNumber(p.organization.paymentSettings?.receiptPrefix ?? "RC-", p.receiptNumber);
  const data: ReceiptData = {
    organization: { name: p.organization.name, legalName: p.organization.legalName, legalAddress: p.organization.legalAddress, ice: p.organization.ice, rcNumber: p.organization.rcNumber, taxIdNumber: p.organization.taxIdNumber },
    number,
    date: formatDate(p.paidAt),
    payerName: p.payerName,
    object: purposeText(p, locale === "ar" ? "fr" : locale),
    part: PART_OF(p.part),
    amountCents: p.amountCents,
    methodLabel: p.methodLabel,
    providerRef: p.providerRef ?? "",
    refunds: p.refunds.map((r) => ({ date: formatDate(r.completedAt ?? at), amountCents: r.amountCents })),
  };
  return { bytes: await renderReceiptPdf(data, labels, at), filename: `${number}.pdf` };
}

export async function sendReceipt(organizationId: string, paymentId: string, n: Notifier = notifier()): Promise<boolean> {
  try {
    return await runInOrganization(organizationId, async () => {
      const p = await loadPayment(paymentId);
      if (!p || p.status !== "SUCCEEDED" || !p.payerEmail || !p.receiptNumber) return false;
      const pdf = await receiptPdf(paymentId);
      if (!pdf) return false;
      const locale = localeOf(p);
      const m = messages(locale).payments.receiptMail;
      const vars = { name: firstName(p.payerName), amount: guestMad(p.amountCents, locale), purpose: purposeText(p, locale), date: formatDate(p.paidAt!), number: pdf.filename.replace(/\.pdf$/, ""), organization: p.organization.name };
      const r = await n.send({ kind: "payment-receipt", to: { email: p.payerEmail, name: p.payerName }, subject: fill(m.subject, vars), text: fill(m.text, vars).replace(/\s+,/, ","), channels: ["email"], attachments: [{ name: pdf.filename, contentType: "application/pdf", bytes: pdf.bytes }] });
      await db.payment.update({ where: { id: p.id }, data: { receiptSentAt: r.delivered ? new Date() : null } });
      return r.delivered;
    });
  } catch (e) {
    console.error(`[payments] receipt of ${paymentId}: ${(e as Error).message}`);
    return false;
  }
}

export async function notifyRefund(organizationId: string, refundId: string, n: Notifier = notifier()): Promise<boolean> {
  try {
    return await runInOrganization(organizationId, async () => {
      const r = await db.paymentRefund.findFirst({ where: { id: refundId, organizationId }, select: { amountCents: true, paymentId: true } });
      const p = r && (await loadPayment(r.paymentId));
      if (!r || !p?.payerEmail) return false;
      const locale = localeOf(p);
      const m = messages(locale).payments.refundMail;
      const vars = { name: firstName(p.payerName), amount: guestMad(r.amountCents, locale), number: p.receiptNumber ? receiptNumber(p.organization.paymentSettings?.receiptPrefix ?? "RC-", p.receiptNumber) : "", purpose: purposeText(p, locale), organization: p.organization.name };
      return (await n.send({ kind: "payment-refund", to: { email: p.payerEmail, name: p.payerName }, subject: fill(m.subject, vars), text: fill(m.text, vars).replace(/\s+,/, ","), channels: ["email"] })).delivered;
    });
  } catch (e) {
    console.error(`[payments] refund notice ${refundId}: ${(e as Error).message}`);
    return false;
  }
}

export async function notifyDatesTaken(organizationId: string, paymentId: string, n: Notifier = notifier()): Promise<boolean> {
  try {
    return await runInOrganization(organizationId, async () => {
      const p = await loadPayment(paymentId);
      if (!p?.payerEmail) return false;
      const locale = localeOf(p);
      const m = messages(locale).payments.datesTakenMail;
      const vars = { name: firstName(p.payerName), amount: guestMad(p.amountCents, locale), purpose: purposeText(p, locale), organization: p.organization.name };
      return (await n.send({ kind: "payment-dates-taken", to: { email: p.payerEmail, name: p.payerName }, subject: fill(m.subject, vars), text: fill(m.text, vars).replace(/\s+,/, ","), channels: ["email"] })).delivered;
    });
  } catch (e) {
    console.error(`[payments] dates-taken notice ${paymentId}: ${(e as Error).message}`);
    return false;
  }
}

/** The link that opens the payment of what is due on a stay (no sign-in: the signature is the key). */
export function balanceLink(bookingId: string, locale: string, origin = publicOriginFromEnv()): string {
  return `${origin}/paiement/solde/${bookingId}?s=${balanceLinkSignature(bookingId)}&lang=${matchLocale(locale) ?? DEFAULT_GUEST_LOCALE}`;
}

export async function sendBalanceReminder(organizationId: string, bookingId: string, dueCents: number, dueOn: Date, n: Notifier = notifier()): Promise<boolean> {
  try {
    return await runInOrganization(organizationId, async () => {
      const b = await db.booking.findFirst({
        where: { id: bookingId, organizationId },
        select: { checkIn: true, checkOut: true, guestLocale: true, guestEmail: true, guestName: true, guest: { select: { email: true, name: true } }, listing: { select: { title: true, titleTranslations: true } }, organization: { select: { name: true } } },
      });
      const email = b?.guest?.email ?? b?.guestEmail;
      if (!b || !email) return false;
      const locale = matchLocale(b.guestLocale) ?? DEFAULT_GUEST_LOCALE;
      const t = messages(locale).payments;
      const purpose = fill(t.purpose.BOOKING, { from: formatDate(b.checkIn), to: formatDate(b.checkOut), listing: pickTranslated(b.listing.title, b.listing.titleTranslations, locale).text });
      const vars = { name: firstName(b.guest?.name ?? b.guestName ?? ""), amount: guestMad(dueCents, locale), date: formatDate(dueOn), purpose, link: balanceLink(bookingId, locale), organization: b.organization.name };
      return (await n.send({ kind: "payment-balance", to: { email, name: b.guest?.name ?? b.guestName }, subject: fill(t.balanceMail.subject, vars), text: fill(t.balanceMail.text, vars).replace(/\s+,/, ","), channels: ["email"] })).delivered;
    });
  } catch (e) {
    console.error(`[payments] balance reminder ${bookingId}: ${(e as Error).message}`);
    return false;
  }
}
