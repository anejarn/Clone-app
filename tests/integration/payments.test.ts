import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * V2-1, paiement en ligne, through the simulated provider and the real server code: a direct booking paid by deposit
 * (the booking created by the payment's success, the balance, receipts numbered per organization, the journal), the
 * webhook replayed, a tampered signature, an amount mismatch, a failed payment, dates taken while paying (automatic full
 * refund), a guest's cancellation refunded by the home's policy (the kept part in the stay's split), an associé's
 * partial refund, a conciergerie request paid from the guide, a resident's request paid from the portal, the worker's
 * job, the reconciliation — and isolation between organizations on every new route and action, also by RLS alone.
 * Two organizations created here; their rows are removed at the end (the journal is append-only and stays).
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn(), revalidateTag: vi.fn() }));

const { db } = await import("@/lib/server/db");
const { runInOrganization, runWithoutScope } = await import("@/lib/server/db-scope");
const { setPaymentsProvider } = await import("@/lib/payments");
const { SimulatedPaymentProvider } = await import("@/lib/payments/simulated");
const { setNotifier } = await import("@/lib/notifications");
const { createBooking, cancelBooking } = await import("@/lib/server/bookings");
const checkout = await import("@/lib/server/payments/checkout");
const refunds = await import("@/lib/server/payments/refunds");
const views = await import("@/lib/server/payments/views");
const { runPayments } = await import("@/lib/server/payments/jobs");
const { stayGuideLink } = await import("@/lib/messaging/auto");
const setup = await import("@/lib/server/syndic/setup");
const adminActions = await import("@/app/admin/paiements/actions");
const guideActions = await import("@/app/guide/[token]/actions");
const coownerActions = await import("@/app/copropriete/actions");
const { POST: callbackPost } = await import("@/app/api/payments/callback/[provider]/route");
const { POST: simulatedPost } = await import("@/app/api/payments/simulated/route");
const { POST: checkoutPost } = await import("@/app/api/payments/checkout/route");
const { GET: receiptGet } = await import("@/app/paiement/recu/[id]/route");
const { GET: adminReceiptGet } = await import("@/app/api/admin/payments/[id]/receipt/route");
const { addNights, isoNight } = await import("@/lib/pricing");
const { staffToday } = await import("@/lib/server/admin/bookings");
const { makeUser } = await import("./helpers");
const { signedInMember } = await import("./staff");
const { pdfText } = await import("../support/pdf-text");

type Notification = import("@/lib/notifications").Notification;
type Authorized = import("@/lib/server/authz").Authorized;

const ORIGIN = "http://localhost:3100";
const TAG = `PAY${Date.now()}`;
const today = isoNight(staffToday());
const D = (n: number) => addNights(today, n);
const sim = new SimulatedPaymentProvider(process.env.BETTER_AUTH_SECRET!);
const sent: Notification[] = [];
const ctxCheckout = { baseUrl: ORIGIN };

let org: string;
let otherOrg: string;
let home: string;
let home2: string;
let otherHome: string;
let guest: { id: string; email: string; name: string };
let guest2: { id: string; email: string; name: string };
let admin: { headers: Headers; actor: Authorized };
let agent: { headers: Headers };
let otherAdmin: { headers: Headers; actor: Authorized };

const as = (h: Headers) => {
  ctx.headers = h;
};
const inOrg = <T,>(fn: () => Promise<T>) => runInOrganization(org, fn);
function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}
async function member(role: Role, organizationId: string): Promise<{ headers: Headers; actor: Authorized }> {
  const m = await signedInMember({ role, organizationId, twoFactor: role === "ADMIN" || role === "AGENT", name: `${role} ${TAG}` });
  return { headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: true }, organizationId } };
}
async function makeHome(organizationId: string, title: string) {
  const place = await db.place.findFirstOrThrow({ where: { slug: "agdal" } });
  const owner = await db.user.create({ data: { name: `Propriétaire ${TAG}`, email: `owner-${TAG}-${Math.random().toString(36).slice(2, 8)}@test.sigma.test`, role: "OWNER", organizationId } });
  return (await db.listing.create({ data: { title: `${title} ${TAG}`, description: "x", organizationId, placeId: place.id, ownerId: owner.id, address: `Rue ${TAG}`, lat: 31.6, lng: -8, maxGuests: 4, minNights: 1, priceCents: 100_000, cleaningFeeCents: 20_000, commissionBps: 2000 } })).id;
}
const stay = (listingId: string, from: number, to: number) => ({ listingId, checkIn: D(from), checkOut: D(to), adults: 2, children: 0, infants: 0, pets: 0, locale: "es" as const });

/** The tester's choice on the simulated bank's page: POST /api/payments/simulated, as the page's form does. */
async function choose(redirectUrl: string, outcome: "success" | "failure" | "cancel", over: Record<string, string> = {}) {
  const q = Object.fromEntries(new URL(redirectUrl).searchParams);
  const body = new URLSearchParams({ ...q, ...over, outcome });
  return simulatedPost(new Request(`${ORIGIN}/api/payments/simulated`, { method: "POST", body, headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" } }));
}
const callback = (body: string, headers: Headers) => callbackPost(new Request(`${ORIGIN}/api/payments/callback/simulated`, { method: "POST", body, headers }), { params: Promise.resolve({ provider: "simulated" }) });
const refOf = (redirectUrl: string) => new URL(redirectUrl).searchParams.get("ref")!;
const keyOf = (location: string) => new URL(location, ORIGIN).searchParams.get("k")!;
async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    const r = await p;
    throw new Error(`no redirect: ${JSON.stringify(r)}`);
  } catch (e) {
    const digest = (e as { digest?: string }).digest;
    if (!digest?.startsWith("NEXT_REDIRECT")) throw e;
    return digest.split(";")[2];
  }
}
const entries = (paymentId: string) => db.financialEntry.findMany({ where: { paymentId }, orderBy: { seq: "asc" }, select: { kind: true, account: true, amountCents: true, bookingId: true, ownerId: true, listingId: true } });

beforeAll(async () => {
  setPaymentsProvider(sim);
  setNotifier({ name: "test", channels: ["email"], send: async (n) => (sent.push(n), { delivered: true, channel: "email" }) });
  org = (await db.organization.create({ data: { name: `Paiements ${TAG}`, slug: `pay-${TAG.toLowerCase()}`, legalName: "Org Paiements SARL" } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre ${TAG}`, slug: `pay-other-${TAG.toLowerCase()}` } })).id;
  await db.paymentSettings.create({ data: { organizationId: org, enabled: true, bookingMode: "DEPOSIT", depositBps: 3000, balanceDueDays: 14, requireForConfirmation: true, feeBps: 180, feeFixedCents: 0, cancellationDefault: "MODERATE" } });
  await db.paymentSettings.create({ data: { organizationId: otherOrg, enabled: true } });
  home = await makeHome(org, "Villa Agdal");
  home2 = await makeHome(org, "Riad Agdal");
  otherHome = await makeHome(otherOrg, "Autre villa");
  const g = await makeUser("Lucia");
  guest = { id: g.id, email: g.email, name: g.name };
  const g2 = await makeUser("Pablo");
  guest2 = { id: g2.id, email: g2.email, name: g2.name };
  admin = await member("ADMIN", org);
  agent = await member("AGENT", org);
  otherAdmin = await member("ADMIN", otherOrg);
});

afterAll(async () => {
  setPaymentsProvider(undefined);
  setNotifier(undefined);
  const orgs = { organizationId: { in: [org, otherOrg] } };
  await db.$transaction([
    db.paymentEvent.deleteMany({ where: orgs }),
    db.paymentRefund.deleteMany({ where: orgs }),
    db.payment.deleteMany({ where: orgs }),
    db.bookingPaymentPlan.deleteMany({ where: orgs }),
    db.paymentSettings.deleteMany({ where: orgs }),
    db.serviceRequest.deleteMany({ where: orgs }),
    db.service.deleteMany({ where: orgs }),
    db.partner.deleteMany({ where: orgs }),
    db.copropriete.deleteMany({ where: orgs }),
    db.task.deleteMany({ where: orgs }),
    db.guideLink.deleteMany({ where: orgs }),
    db.bookingFinance.deleteMany({ where: orgs }),
    db.booking.deleteMany({ where: orgs }),
    db.listing.deleteMany({ where: orgs }),
  ]);
});

describe("a direct booking paid by deposit through the simulated provider", () => {
  let paymentId: string;
  let bookingId: string;
  let callbackBody: { body: string; headers: Headers };

  it("asks the deposit; the booking exists only once the payment succeeded; receipt, guide and journal follow", async () => {
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 30, 33), ctxCheckout));
    expect(r.bookingId).toBeNull();
    expect(r.redirectUrl).toContain(`${ORIGIN}/paiement/simulation?`);
    paymentId = r.paymentId;
    const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    // 3 nights × 1 000 + 200 cleaning = 3 200 MAD; 30 % deposit.
    expect(p).toMatchObject({ status: "PENDING", purpose: "BOOKING", part: "DEPOSIT", amountCents: 96_000, currency: "MAD", provider: "simulated", bookingId: null, locale: "es" });
    expect(await db.booking.count({ where: { listingId: home } })).toBe(0);
    // The simulated bank's page shows the amount it was given, signed.
    expect(sim.verifyPage(Object.fromEntries(new URL(r.redirectUrl).searchParams))?.amountCents).toBe(96_000);

    const before = sent.length;
    const res = await choose(r.redirectUrl, "success");
    expect(res.status).toBe(303);
    const location = res.headers.get("location")!;
    expect(location).toBe(`${ORIGIN}/paiement/retour/${paymentId}?k=${keyOf(location)}`);

    const paid = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { booking: { include: { paymentPlan: true } } } });
    expect(paid).toMatchObject({ status: "SUCCEEDED", methodLabel: "Carte bancaire (simulation)", feeCents: 1_728, receiptNumber: 1 });
    expect(paid.booking).toMatchObject({ status: "CONFIRMED", source: "DIRECT", guestId: guest.id, totalCents: 320_000, guestLocale: "es" });
    expect(paid.booking!.paymentPlan).toMatchObject({ mode: "DEPOSIT", totalCents: 320_000, depositCents: 96_000, cancellationPolicy: "MODERATE" });
    bookingId = paid.bookingId!;
    // The journal: received and fee, linked to the booking and its home, never to an owner.
    expect(await entries(paymentId)).toEqual([
      { kind: "PAYMENT", account: "PAYMENT_RECEIVED", amountCents: 96_000, bookingId, ownerId: null, listingId: home },
      { kind: "PAYMENT", account: "PAYMENT_FEE", amountCents: 1_728, bookingId, ownerId: null, listingId: home },
    ]);
    // The receipt (Spanish, with its PDF) and the welcome guide.
    const mails = sent.slice(before);
    const receipt = mails.find((n) => n.kind === "payment-receipt")!;
    expect(receipt.to.email).toBe(guest.email);
    expect(receipt.subject).toContain("Recibo RC-000001");
    expect(await pdfText(receipt.attachments![0].bytes)).toContain("Recibo de pago");
    expect(mails.some((n) => n.kind === "guide")).toBe(true);
    // The return page's data, with the key only.
    expect(await views.payerPayment(paymentId, { key: keyOf(location) })).toMatchObject({ status: "SUCCEEDED", bookingId });
    expect(await views.payerPayment(paymentId, { key: "x".repeat(43) })).toBeNull();
    const ok = await receiptGet(new Request(`${ORIGIN}/paiement/recu/${paymentId}?k=${keyOf(location)}`), { params: Promise.resolve({ id: paymentId }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect((await receiptGet(new Request(`${ORIGIN}/paiement/recu/${paymentId}`), { params: Promise.resolve({ id: paymentId }) })).status).toBe(404);
    callbackBody = sim.callbackFor({ ref: paid.providerRef!, amountCents: 96_000, currency: "MAD" }, "SUCCEEDED");
  });

  it("applies the same event once (webhook replayed), and a fresh success event changes nothing", async () => {
    const replay = await callback(callbackBody.body, callbackBody.headers);
    expect(replay.status).toBe(200);
    expect(await callback(callbackBody.body, callbackBody.headers).then((r) => r.status)).toBe(200);
    const events = await db.paymentEvent.findMany({ where: { paymentId }, orderBy: { receivedAt: "asc" } });
    expect(events.map((e) => e.outcome)).toEqual(["APPLIED", "IGNORED"]);
    expect(await entries(paymentId)).toHaveLength(2);
    expect(await db.booking.count({ where: { listingId: home } })).toBe(1);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).receiptNumber).toBe(1);
  });

  it("refuses a tampered signature, a changed body and a foreign origin: nothing applied", async () => {
    const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const cb = sim.callbackFor({ ref: p.providerRef!, amountCents: 96_000, currency: "MAD" }, "FAILED");
    const bad = new Headers(cb.headers);
    bad.set("x-simulated-signature", cb.headers.get("x-simulated-signature")!.replace(/.$/, (c) => (c === "0" ? "1" : "0")));
    expect((await callback(cb.body, bad)).status).toBe(401);
    expect((await callback(cb.body.replace("FAILED", "SUCCEEDED"), cb.headers)).status).toBe(401);
    const foreign = new Headers(cb.headers);
    foreign.set("origin", "https://evil.example");
    expect((await callback(cb.body, foreign)).status).toBe(403);
    expect(await db.paymentEvent.count({ where: { paymentId } })).toBe(2);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe("SUCCEEDED");
  });

  it("asks the balance next; receipts are numbered in sequence per organization", async () => {
    const due = await inOrg(() => checkout.startBookingDue(org, { id: guest.id }, bookingId, ctxCheckout));
    const p = await db.payment.findUniqueOrThrow({ where: { id: due.paymentId } });
    expect(p).toMatchObject({ part: "BALANCE", amountCents: 224_000, bookingId });
    await choose(due.redirectUrl, "success");
    expect(await db.payment.findUniqueOrThrow({ where: { id: due.paymentId } })).toMatchObject({ status: "SUCCEEDED", receiptNumber: 2 });
    const mine = await inOrg(() => views.guestBookingPayments(org, guest.id, [bookingId]));
    expect(mine.get(bookingId)).toMatchObject({ state: "PAID", paidCents: 320_000, dueCents: 0, nextCents: 0 });
    expect(mine.get(bookingId)!.receipts.map((r) => r.number)).toEqual(["RC-000001", "RC-000002"]);
    // Nothing left to pay.
    await expect(inOrg(() => checkout.startBookingDue(org, { id: guest.id }, bookingId, ctxCheckout))).rejects.toMatchObject({ code: "NOTHING_DUE" });
    // Someone else's booking reads as missing.
    await expect(inOrg(() => checkout.startBookingDue(org, { id: guest2.id }, bookingId, ctxCheckout))).rejects.toMatchObject({ status: 404 });
  });

  it("refunds a guest's cancellation by the home's policy and keeps the rest in the stay's split", async () => {
    // Cancelled 30 days before arrival under MODERATE: everything paid is refunded.
    const before = sent.length;
    await inOrg(() => cancelBooking(org, guest.id, bookingId));
    const r = await inOrg(() => refunds.refundOnGuestCancellation(org, bookingId));
    expect(r).toEqual({ refundedCents: 320_000, keptCents: 0 });
    const ps = await db.payment.findMany({ where: { bookingId }, orderBy: { createdAt: "asc" } });
    expect(ps.map((p) => p.refundedCents)).toEqual([96_000, 224_000]);
    expect(sent.slice(before).filter((n) => n.kind === "payment-refund")).toHaveLength(2);
    expect((await entries(ps[1].id)).filter((e) => e.kind === "PAYMENT_REFUND")).toEqual([{ kind: "PAYMENT_REFUND", account: "PAYMENT_REFUNDED", amountCents: -224_000, bookingId, ownerId: null, listingId: home }]);
    // Nothing kept: the cancelled stay has no revenue.
    expect((await db.bookingFinance.findUniqueOrThrow({ where: { bookingId } })).grossOverrideCents).toBeNull();
    // Cancelling again refunds nothing more.
    expect(await inOrg(() => refunds.refundOnGuestCancellation(org, bookingId))).toEqual({ refundedCents: 0, keptCents: 0 });
  });
});

describe("a stay paid in full, cancelled late: half kept by the policy", () => {
  it("refunds 50 % and posts the kept half as the cancelled stay's revenue", async () => {
    await db.listing.update({ where: { id: home2 }, data: { cancellationPolicy: "MODERATE" } });
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home2, 3, 5), ctxCheckout));
    const p0 = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    // Arrival in 3 days, balance due 14 days before: everything now.
    expect(p0).toMatchObject({ part: "FULL", amountCents: 220_000 });
    await choose(r.redirectUrl, "success");
    const p = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    await inOrg(() => cancelBooking(org, guest.id, p.bookingId!));
    expect(await inOrg(() => refunds.refundOnGuestCancellation(org, p.bookingId!))).toEqual({ refundedCents: 110_000, keptCents: 110_000 });
    const f = await db.bookingFinance.findUniqueOrThrow({ where: { bookingId: p.bookingId! } });
    expect(f).toMatchObject({ grossOverrideCents: 110_000, status: "COMPLETE", grossCents: 110_000, commissionCents: 22_000 });
    const recon = await inOrg(() => views.reconciliation(org));
    expect(recon.bookings.find((b) => b.bookingId === p.bookingId)).toMatchObject({ status: "CANCELLED", paidCents: 110_000, issue: null });
  });
});

describe("refusals and anomalies", () => {
  it("a failed or cancelled payment creates nothing", async () => {
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 40, 42), ctxCheckout));
    expect((await choose(r.redirectUrl, "failure")).status).toBe(303);
    expect(await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).toMatchObject({ status: "FAILED", bookingId: null, receiptNumber: null });
    expect(await db.booking.count({ where: { listingId: home, checkIn: new Date(`${D(40)}T00:00:00Z`) } })).toBe(0);
    expect(await db.financialEntry.count({ where: { paymentId: r.paymentId } })).toBe(0);
    const c = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 40, 42), ctxCheckout));
    await choose(c.redirectUrl, "cancel");
    expect((await db.payment.findUniqueOrThrow({ where: { id: c.paymentId } })).status).toBe("CANCELLED");
  });

  it("a callback with another amount is rejected and flagged; the page refuses a changed amount", async () => {
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 50, 52), ctxCheckout));
    expect((await choose(r.redirectUrl, "success", { amount: "1" })).status).toBe(400);
    const cb = sim.callbackFor({ ref: refOf(r.redirectUrl), amountCents: 100, currency: "MAD" }, "SUCCEEDED");
    expect((await callback(cb.body, cb.headers)).status).toBe(400);
    const p = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId }, include: { events: true } });
    expect(p).toMatchObject({ status: "PENDING", anomaly: "AMOUNT_MISMATCH", bookingId: null });
    expect(p.events.map((e) => [e.outcome, e.reason])).toEqual([["REJECTED", "AMOUNT_MISMATCH"]]);
    const eur = sim.callbackFor({ ref: refOf(r.redirectUrl), amountCents: p.amountCents, currency: "EUR" }, "SUCCEEDED");
    expect((await callback(eur.body, eur.headers)).status).toBe(400);
    const recon = await inOrg(() => views.reconciliation(org));
    expect(recon.rejected.filter((e) => e.paymentId === r.paymentId)).toHaveLength(2);
    expect(recon.unmatched).toBeGreaterThan(0);
  });

  it("an unknown payment reference is rejected without touching any organization", async () => {
    const cb = sim.callbackFor({ ref: "sim_unknownunknownunknown", amountCents: 100, currency: "MAD" }, "SUCCEEDED");
    expect((await callback(cb.body, cb.headers)).status).toBe(404);
    expect(await db.paymentEvent.findFirst({ where: { providerRef: "sim_unknownunknownunknown" } })).toMatchObject({ organizationId: null, outcome: "REJECTED", reason: "UNKNOWN_PAYMENT" });
  });

  it("dates taken while paying: no booking, the payment refunded in full automatically, the guest told", async () => {
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 60, 63), ctxCheckout));
    await inOrg(() => createBooking(org, guest2.id, stay(home, 61, 62)));
    const before = sent.length;
    await choose(r.redirectUrl, "success");
    const p = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId }, include: { refunds: true } });
    expect(p).toMatchObject({ status: "SUCCEEDED", anomaly: "DATES_TAKEN", bookingId: null, refundedCents: p.amountCents });
    expect(p.refunds).toHaveLength(1);
    expect(sent.slice(before).map((n) => n.kind)).toEqual(expect.arrayContaining(["payment-dates-taken", "payment-receipt"]));
    // Received then refunded in the journal, without a booking.
    expect((await entries(p.id)).map((e) => [e.account, e.amountCents])).toEqual([
      ["PAYMENT_RECEIVED", p.amountCents],
      ["PAYMENT_FEE", p.feeCents],
      ["PAYMENT_REFUNDED", -p.amountCents],
    ]);
  });

  it("refuses everything when online payment is off", async () => {
    await db.paymentSettings.update({ where: { organizationId: org }, data: { enabled: false } });
    await expect(inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 70, 72), ctxCheckout))).rejects.toMatchObject({ code: "PAYMENTS_OFF" });
    await db.paymentSettings.update({ where: { organizationId: org }, data: { enabled: true } });
    await db.listing.update({ where: { id: home }, data: { paymentMode: "NONE" } });
    await expect(inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 70, 72), ctxCheckout))).rejects.toMatchObject({ code: "PAYMENTS_OFF" });
    await db.listing.update({ where: { id: home }, data: { paymentMode: null } });
  });

  it("confirms at once when the organization doesn't require payment, then asks the deposit", async () => {
    await db.paymentSettings.update({ where: { organizationId: org }, data: { requireForConfirmation: false } });
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 80, 82), ctxCheckout));
    expect(r.bookingId).not.toBeNull();
    expect(await db.booking.findUniqueOrThrow({ where: { id: r.bookingId! } })).toMatchObject({ status: "CONFIRMED" });
    expect(await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).toMatchObject({ part: "DEPOSIT", bookingId: r.bookingId, amountCents: 66_000 });
    await db.paymentSettings.update({ where: { organizationId: org }, data: { requireForConfirmation: true } });
  });
});

describe("an associé's refund", () => {
  let paymentId: string;
  beforeAll(async () => {
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 90, 92), ctxCheckout));
    await choose(r.redirectUrl, "success");
    paymentId = r.paymentId;
  });

  it("is for associés of the organization only, with double authentification", async () => {
    as(agent.headers);
    expect((await adminActions.refundAction(paymentId, {}, form({ amount: "10", reason: "geste" }))).error).toMatch(/Accès refusé/);
    as(otherAdmin.headers);
    expect((await adminActions.refundAction(paymentId, {}, form({ amount: "10", reason: "geste" }))).error).toBe("Paiement introuvable.");
    as(new Headers());
    expect((await adminActions.refundAction(paymentId, {}, form({ amount: "10", reason: "geste" }))).error).toMatch(/Connectez-vous/);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).refundedCents).toBe(0);
  });

  it("refunds a part, never more than what remains, journaled and audited", async () => {
    as(admin.headers);
    expect(await adminActions.refundAction(paymentId, {}, form({ amount: "150,50", reason: "Geste commercial" }))).toMatchObject({ message: "Remboursement effectué." });
    const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(p.refundedCents).toBe(15_050);
    expect((await adminActions.refundAction(paymentId, {}, form({ amount: "1000000", reason: "trop" }))).error).toBe("Le remboursement dépasse ce qui reste remboursable sur ce paiement.");
    expect((await adminActions.refundAction(paymentId, {}, form({ amount: "10", reason: "" }))).error).toBe("Indiquez la raison du remboursement.");
    const e = await entries(paymentId);
    expect(e.filter((x) => x.kind === "PAYMENT_REFUND").map((x) => x.amountCents)).toEqual([-15_050]);
    expect(await db.auditLog.count({ where: { organizationId: org, action: "payment.refunded", targetId: paymentId, actorId: admin.actor.user.id } })).toBe(1);
    const detail = await inOrg(() => views.adminPayment(org, paymentId));
    expect(detail?.refundableCents).toBe(p.amountCents - 15_050);
    expect(detail?.suggestion).toMatchObject({ policy: "MODERATE", cancelled: false, refundBps: 10_000 });
    // The other organization sees nothing of it.
    expect(await runInOrganization(otherOrg, () => views.adminPayment(otherOrg, paymentId))).toBeNull();
    expect(await runInOrganization(otherOrg, () => db.payment.count({ where: { id: paymentId } }))).toBe(0);
    expect(await runInOrganization(otherOrg, () => db.paymentRefund.count({ where: { paymentId } }))).toBe(0);
    expect(await runWithoutScope(() => db.payment.count({ where: { id: paymentId } }))).toBe(0);
  });

  it("serves the receipt to the organization's associés only", async () => {
    const get = (h: Headers) => adminReceiptGet(new Request(`${ORIGIN}/api/admin/payments/${paymentId}/receipt`, { headers: h }), { params: Promise.resolve({ id: paymentId }) });
    const ok = await get(admin.headers);
    expect(ok.status).toBe(200);
    expect(await pdfText(new Uint8Array(await ok.arrayBuffer()))).toContain("Reembolsos");
    expect((await get(otherAdmin.headers)).status).toBe(404);
    expect((await get(agent.headers)).status).toBe(403);
    expect((await get(new Headers())).status).toBe(401);
  });
});

describe("parameters and homes' rules (associés)", () => {
  const settings = { enabled: "on", bookingMode: "DEPOSIT", depositPercent: "40", balanceDueDays: "10", requireForConfirmation: "on", servicesEnabled: "on", residentEnabled: "on", feePercent: "1,8", feeFixed: "0", checkoutMinutes: "30", balanceReminderDays: "3", receiptPrefix: "RC-", cancellationDefault: "MODERATE", "tiers.FLEXIBLE": "1:100", "tiers.MODERATE": "5:100, 1:50", "tiers.STRICT": "14:100, 7:50" };
  it("saves its own organization's parameters only", async () => {
    as(agent.headers);
    expect((await adminActions.saveSettingsAction({}, form(settings))).error).toMatch(/Accès refusé/);
    as(otherAdmin.headers);
    expect(await adminActions.saveSettingsAction({}, form({ ...settings, depositPercent: "50" }))).toMatchObject({ message: "Paramètres enregistrés." });
    expect((await db.paymentSettings.findUniqueOrThrow({ where: { organizationId: org } })).depositBps).toBe(3000);
    expect((await db.paymentSettings.findUniqueOrThrow({ where: { organizationId: otherOrg } })).depositBps).toBe(5000);
    as(admin.headers);
    expect((await adminActions.saveSettingsAction({}, form({ ...settings, depositPercent: "0" }))).error).toMatch(/Acompte/);
    expect(await adminActions.saveSettingsAction({}, form(settings))).toMatchObject({ message: "Paramètres enregistrés." });
    expect((await db.paymentSettings.findUniqueOrThrow({ where: { organizationId: org } })).depositBps).toBe(4000);
  });
  it("sets a home's rule; another organization's home reads as missing", async () => {
    as(admin.headers);
    expect(await adminActions.saveListingRuleAction(home2, {}, form({ mode: "FULL", policy: "STRICT" }))).toMatchObject({ message: "Règle du logement enregistrée." });
    expect(await db.listing.findUniqueOrThrow({ where: { id: home2 }, select: { paymentMode: true, cancellationPolicy: true } })).toEqual({ paymentMode: "FULL", cancellationPolicy: "STRICT" });
    expect((await adminActions.saveListingRuleAction(otherHome, {}, form({ mode: "FULL", policy: "" }))).error).toBe("Bien introuvable.");
    as(otherAdmin.headers);
    expect((await adminActions.saveListingRuleAction(home2, {}, form({ mode: "NONE", policy: "" }))).error).toBe("Bien introuvable.");
    expect((await db.listing.findUniqueOrThrow({ where: { id: home2 } })).paymentMode).toBe("FULL");
  });
});

describe("the checkout route", () => {
  it("needs a signed-in guest, and only reaches the public organization's bookings", async () => {
    const post = (h: Headers, body: unknown) => checkoutPost(new Request(`${ORIGIN}/api/payments/checkout`, { method: "POST", headers: { ...Object.fromEntries(h), "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
    expect((await post(new Headers(), { bookingId: "abc" })).status).toBe(401);
    const g = await signedInMember({ role: "GUEST", organizationId: null, name: `Guest ${TAG}` });
    const own = await db.booking.findFirstOrThrow({ where: { organizationId: org, status: "CONFIRMED" }, select: { id: true } });
    // A booking of another organization than the site's reads as missing.
    expect((await post(g.headers, { bookingId: own.id })).status).toBe(404);
    const cross = new Headers(g.headers);
    cross.set("origin", "https://evil.example");
    expect((await checkoutPost(new Request(`${ORIGIN}/api/payments/checkout`, { method: "POST", headers: cross, body: JSON.stringify({ bookingId: own.id }) }))).status).toBe(403);
  });
});

describe("a conciergerie request paid from the guide", () => {
  let token: string;
  let requestId: string;
  let otherRequestId: string;
  beforeAll(async () => {
    const b = await inOrg(() => createBooking(org, guest2.id, stay(home2, 1, 4)));
    const link = await inOrg(() => db.$transaction((tx) => stayGuideLink(tx, org, b.id, "fr")));
    token = new URL(link!).pathname.split("/").pop()!;
    const partner = await db.partner.create({ data: { organizationId: org, name: `Chauffeur ${TAG}`, type: "TRANSFER", phone: "+212600000009", preferredChannel: "PHONE" } });
    const service = await db.service.create({ data: { organizationId: org, partnerId: partner.id, category: "TRANSFER", title: { fr: "Transfert aéroport" }, pricingModel: "PER_TRIP", salePriceCents: 30_000, partnerPriceCents: 20_000 } });
    const base = { organizationId: org, bookingId: b.id, serviceId: service.id, partnerId: partner.id, serviceDate: new Date(`${D(2)}T00:00:00Z`), startMinutes: 600, scheduledAt: new Date(`${D(2)}T10:00:00Z`), quantity: 1, persons: 2, titleSnapshot: "Transfert aéroport", category: "TRANSFER" as const, pricingModel: "PER_TRIP" as const, unitSaleCents: 30_000, unitPartnerCents: 20_000, saleTotalCents: 30_000, partnerTotalCents: 20_000, marginCents: 10_000, contactPhone: "+34600000000", guestLocale: "fr", sentAt: new Date(Date.now() - 60_000), sentVia: "PHONE" as const };
    requestId = (await db.serviceRequest.create({ data: { ...base, status: "CONFIRMED", confirmedAt: new Date() } })).id;
    otherRequestId = (await db.serviceRequest.create({ data: { ...base, status: "SENT_TO_PARTNER" } })).id;
  });

  it("pays a confirmed request: marked paid ONLINE, journaled with the request, receipt sent", async () => {
    as(new Headers());
    const url = await redirectOf(guideActions.payServiceAction(token, requestId));
    expect(url).toContain("/paiement/simulation?");
    await choose(url, "success");
    const r = await db.serviceRequest.findUniqueOrThrow({ where: { id: requestId } });
    expect(r).toMatchObject({ paymentMethod: "ONLINE", paidById: null });
    const p = await db.payment.findFirstOrThrow({ where: { serviceRequestId: requestId } });
    expect(p).toMatchObject({ status: "SUCCEEDED", purpose: "SERVICE", amountCents: 30_000 });
    expect((await db.financialEntry.findMany({ where: { paymentId: p.id } })).every((e) => e.serviceRequestId === requestId && e.bookingId === null)).toBe(true);
    expect(await guideActions.payServiceAction(token, requestId)).toEqual({ error: "ALREADY_PAID" });
  });

  it("refuses a request not confirmed, another stay's, a wrong token", async () => {
    expect(await guideActions.payServiceAction(token, otherRequestId)).toEqual({ error: "NOT_PAYABLE" });
    expect(await guideActions.payServiceAction("x".repeat(43), requestId)).toEqual({ error: "NOT_FOUND" });
    const demo = await db.serviceRequest.findFirst({ where: { organizationId: { not: org } }, select: { id: true } });
    if (demo) expect(await guideActions.payServiceAction(token, demo.id)).toEqual({ error: "NOT_FOUND" });
  });

  it("a full refund puts the request back to unpaid", async () => {
    const p = await db.payment.findFirstOrThrow({ where: { serviceRequestId: requestId } });
    await inOrg(() => refunds.refundPaymentAsAdmin(admin.actor, p.id, 30_000, "Transfert annulé par le partenaire"));
    expect(await db.serviceRequest.findUniqueOrThrow({ where: { id: requestId } })).toMatchObject({ paidAt: null, paymentMethod: null });
  });
});

describe("a resident's request paid from the copropriétaires' portal", () => {
  let coowner: Awaited<ReturnType<typeof member>>;
  let otherCoowner: Awaited<ReturnType<typeof member>>;
  let copro: string;
  let requestId: string;
  beforeAll(async () => {
    coowner = await member("COOWNER", org);
    otherCoowner = await member("COOWNER", otherOrg);
    await inOrg(async () => {
      copro = (await setup.createCopropriete(admin.actor, { name: `Résidence ${TAG}`, address: "1 rue", city: "Marrakech", generalTotal: 1000 })).id;
      const lot = (await setup.saveLot(admin.actor, copro, { number: "A1", type: "APARTMENT", floor: 1, surfaceM2: 70, buildingId: null })).id;
      const owner = (await setup.saveOwner(admin.actor, copro, { name: `Résidente ${TAG}`, email: `res-${TAG.toLowerCase()}@test.sigma.test`, phone: "" })).id;
      await setup.setOwnership(admin.actor, copro, lot, [{ ownerId: owner, shareBps: 10_000 }]);
      await db.coproOwner.update({ where: { id: owner }, data: { userId: coowner.actor.user.id } });
      requestId = (await db.residentRequest.create({ data: { organizationId: org, coproprieteId: copro, lotId: lot, coproOwnerId: owner, kind: "MAINTENANCE", status: "ACCEPTED", title: "Réparation climatisation", saleTotalCents: 80_000, costTotalCents: 50_000, marginCents: 30_000, quotedAt: new Date(), acceptedAt: new Date(), locale: "fr" } })).id;
    });
  });

  it("pays the accepted devis; another organization's copropriétaire can't", async () => {
    as(otherCoowner.headers);
    expect(await coownerActions.payResidentAction(copro, requestId)).toEqual({ error: "NOT_FOUND" });
    as(coowner.headers);
    const url = await redirectOf(coownerActions.payResidentAction(copro, requestId));
    await choose(url, "success");
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: requestId } })).toMatchObject({ paymentMethod: "ONLINE", status: "ACCEPTED" });
    const p = await db.payment.findFirstOrThrow({ where: { residentRequestId: requestId } });
    expect(p).toMatchObject({ status: "SUCCEEDED", purpose: "RESIDENT", payerId: coowner.actor.user.id, amountCents: 80_000 });
    expect((await db.financialEntry.findMany({ where: { paymentId: p.id } })).every((e) => e.residentRequestId === null && e.listingId === null && e.ownerId === null)).toBe(true);
    expect(await coownerActions.payResidentAction(copro, requestId)).toEqual({ error: "ALREADY_PAID" });
  });
});

describe("the worker's job and the reconciliation", () => {
  it("expires abandoned checkouts, finalizes a booking left behind, re-syncs the journal (nothing to write)", async () => {
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 100, 101), ctxCheckout));
    await db.payment.update({ where: { id: r.paymentId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await runPayments();
    expect(res.expired).toBeGreaterThanOrEqual(1);
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).status).toBe("EXPIRED");
    // A late success is still honoured.
    await choose(r.redirectUrl, "success");
    expect(await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).toMatchObject({ status: "SUCCEEDED" });
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).bookingId).not.toBeNull();
    const again = await runPayments();
    expect(again.synced).toBe(0);
  });

  it("e-mails the balance link when it comes due", async () => {
    await db.paymentSettings.update({ where: { organizationId: org }, data: { balanceDueDays: 14, depositBps: 3000, balanceReminderDays: 3 } });
    const r = await inOrg(() => checkout.startBookingCheckout(org, guest, stay(home, 16, 17), ctxCheckout));
    await choose(r.redirectUrl, "success");
    const bookingId = (await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).bookingId!;
    // Due on day 2: the reminder window (3 days before) is open.
    expect((await db.bookingPaymentPlan.findUniqueOrThrow({ where: { bookingId } })).balanceDueOn?.toISOString().slice(0, 10)).toBe(D(2));
    const before = sent.length;
    await runPayments();
    const mail = sent.slice(before).find((n) => n.kind === "payment-balance");
    expect(mail?.text).toMatch(new RegExp(`/paiement/solde/${bookingId}\\?s=[0-9a-f]{64}&lang=es`));
    const n = sent.length;
    await runPayments();
    expect(sent.slice(n).filter((x) => x.kind === "payment-balance")).toHaveLength(0);
  });

  it("matches every payment with the journal", async () => {
    const recon = await inOrg(() => views.reconciliation(org));
    const mismatched = recon.lines.filter((l) => l.issues.includes("JOURNAL_MISMATCH"));
    expect(mismatched).toEqual([]);
    expect(recon.lines.length).toBeGreaterThan(5);
    expect(recon.totals.received).toBeGreaterThan(0);
    // The other organization's reconciliation is empty of ours.
    const other = await runInOrganization(otherOrg, () => views.reconciliation(otherOrg));
    expect(other.lines).toEqual([]);
  });
});
