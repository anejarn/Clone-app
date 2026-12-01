import { describe, expect, it } from "vitest";
import { amountDueNow, balanceState, bookingPlan, paidNet, providerFee, refundable, reminderDue } from "@/lib/payments/amounts";
import { allocateRefund, cancellationRefund, DEFAULT_TIERS, daysBeforeArrival, normalizeTiers, parseTiers, refundBpsFor } from "@/lib/payments/cancellation";
import { bookingIssue, expectedJournal, paymentIssues, type ReconPayment } from "@/lib/payments/reconcile";
import { DEFAULT_PAYMENT_SETTINGS, effectiveMode, effectivePolicy, parseSettingsForm, parseTierText, settingsOf, tierText } from "@/lib/payments/settings";
import { createPaymentsProvider, PaymentError } from "@/lib/payments";
import { SIMULATED_SIGNATURE_HEADER, SimulatedPaymentProvider } from "@/lib/payments/simulated";
import { ownerEffect, sigmaEffect } from "@/lib/finance/ledger";
import { renderReceiptPdf } from "@/lib/payments/receipt-pdf";
import { messages } from "@/lib/i18n/messages";
import { pdfText } from "../support/pdf-text";

/** V2-1, online payment: the money rules (deposit, balance, fees, refunds by policy, rounding), the simulated provider's signatures, the reconciliation, the parameters. */

const plan = (over: Partial<Parameters<typeof bookingPlan>[0]> = {}) => bookingPlan({ totalCents: 100_000, mode: "DEPOSIT", depositBps: 3000, balanceDueDays: 14, checkIn: "2027-03-01", today: "2027-01-10", ...over });

describe("deposit and balance", () => {
  it("takes the deposit's percentage, the balance due N days before arrival", () => {
    expect(plan()).toEqual({ mode: "DEPOSIT", totalCents: 100_000, depositCents: 30_000, balanceCents: 70_000, balanceDueOn: "2027-02-15" });
  });
  it("rounds the deposit to the centime, halves away from zero, and the parts add up", () => {
    const p = plan({ totalCents: 100_005, depositBps: 3000 }); // 30 001,5 → 30 002
    expect(p.depositCents).toBe(30_002);
    expect(p.depositCents + p.balanceCents).toBe(100_005);
    expect(plan({ totalCents: 100_001, depositBps: 3333 }).depositCents).toBe(33_330); // 33 330,333…
    expect(plan({ totalCents: 3, depositBps: 100 }).depositCents).toBe(1); // at least one centime
  });
  it("asks everything at once in FULL mode, when the due day has come, or when the deposit is the total", () => {
    expect(plan({ mode: "FULL" })).toMatchObject({ mode: "FULL", depositCents: 100_000, balanceCents: 0, balanceDueOn: null });
    expect(plan({ checkIn: "2027-01-24" }).mode).toBe("FULL"); // due 2027-01-10 = today
    expect(plan({ checkIn: "2027-01-25" }).mode).toBe("DEPOSIT"); // due tomorrow
    expect(plan({ depositBps: 10_000 }).mode).toBe("FULL");
    expect(plan({ balanceDueDays: 0, checkIn: "2027-01-11" }).balanceDueOn).toBe("2027-01-11");
  });
  it("refuses impossible inputs", () => {
    expect(() => plan({ totalCents: 0 })).toThrow(RangeError);
    expect(() => plan({ totalCents: 1.5 })).toThrow(RangeError);
    expect(() => plan({ depositBps: 10_001 })).toThrow(RangeError);
    expect(() => plan({ balanceDueDays: -1 })).toThrow(RangeError);
  });
  it("says what to pay now: deposit, then the balance, never more than what remains", () => {
    const p = plan();
    expect(amountDueNow(p, 0, "2027-01-10")).toEqual({ part: "DEPOSIT", amountCents: 30_000 });
    expect(amountDueNow(p, 30_000, "2027-01-10")).toEqual({ part: "BALANCE", amountCents: 70_000 });
    expect(amountDueNow(p, 100_000, "2027-01-10")).toBeNull();
    expect(amountDueNow(p, 120_000, "2027-01-10")).toBeNull();
    // Nothing paid when the balance is already due: everything.
    expect(amountDueNow(p, 0, "2027-02-15")).toEqual({ part: "FULL", amountCents: 100_000 });
    // A partial refund leaves the rest due.
    expect(amountDueNow(p, 25_000, "2027-01-10")).toEqual({ part: "BALANCE", amountCents: 75_000 });
    expect(amountDueNow({ ...p, mode: "FULL", depositCents: 100_000 }, 0, "2027-01-10")).toEqual({ part: "FULL", amountCents: 100_000 });
  });
  it("tells where a booking stands", () => {
    const p = plan();
    expect(balanceState(p, 0, "2027-01-10").state).toBe("DEPOSIT_DUE");
    expect(balanceState(p, 30_000, "2027-01-10")).toEqual({ state: "BALANCE_DUE", paidCents: 30_000, dueCents: 70_000, dueOn: "2027-02-15" });
    expect(balanceState(p, 30_000, "2027-02-15").state).toBe("BALANCE_DUE");
    expect(balanceState(p, 30_000, "2027-02-16").state).toBe("OVERDUE");
    expect(balanceState(p, 100_000, "2027-02-16").state).toBe("PAID");
    expect(balanceState(p, 100_001, "2027-02-16")).toMatchObject({ state: "OVERPAID", dueCents: -1 });
  });
  it("nets payments and refunds; only a succeeded payment is refundable", () => {
    const ps = [
      { status: "SUCCEEDED", amountCents: 30_000, refundedCents: 5_000 },
      { status: "FAILED", amountCents: 70_000, refundedCents: 0 },
      { status: "SUCCEEDED", amountCents: 70_000, refundedCents: 0 },
    ];
    expect(paidNet(ps)).toBe(95_000);
    expect(refundable(ps[0])).toBe(25_000);
    expect(refundable(ps[0], 20_000)).toBe(5_000);
    expect(refundable(ps[0], 30_000)).toBe(0);
    expect(refundable(ps[1])).toBe(0);
  });
  it("sends the balance reminder when the window opens and again on the due day, never twice a day", () => {
    expect(reminderDue("2027-02-15", "2027-02-11", 3, null)).toBe(false);
    expect(reminderDue("2027-02-15", "2027-02-12", 3, null)).toBe(true);
    expect(reminderDue("2027-02-15", "2027-02-13", 3, "2027-02-12")).toBe(false);
    expect(reminderDue("2027-02-15", "2027-02-15", 3, "2027-02-12")).toBe(true);
    expect(reminderDue("2027-02-15", "2027-02-15", 3, "2027-02-15")).toBe(false);
    expect(reminderDue(null, "2027-02-15", 3, null)).toBe(false);
  });
});

describe("provider fees", () => {
  it("is a rate plus a fixed fee per payment, rounded, at most the amount", () => {
    expect(providerFee(100_000, 0, 0)).toBe(0);
    expect(providerFee(100_000, 180, 0)).toBe(1_800);
    expect(providerFee(100_050, 175, 250)).toBe(1_751 + 250); // 1 750,875 → 1 751
    expect(providerFee(1_000, 1000, 5_000)).toBe(1_000);
    expect(() => providerFee(100, -1, 0)).toThrow(RangeError);
  });
});

describe("cancellation policies", () => {
  it("parses tiers, sorted, refuses invalid ones and keeps the defaults when the stored JSON is wrong", () => {
    expect(normalizeTiers([{ days: 1, refundBps: 5000 }, { days: 5, refundBps: 10_000 }])).toEqual([{ days: 5, refundBps: 10_000 }, { days: 1, refundBps: 5000 }]);
    expect(normalizeTiers([{ days: 1, refundBps: 10_001 }])).toBeNull();
    expect(normalizeTiers([{ days: 1, refundBps: 100 }, { days: 1, refundBps: 200 }])).toBeNull();
    expect(normalizeTiers("x")).toBeNull();
    expect(normalizeTiers([])).toEqual([]);
    expect(parseTiers({ MODERATE: "bad", STRICT: [{ days: 30, refundBps: 10_000 }] })).toEqual({ ...DEFAULT_TIERS, STRICT: [{ days: 30, refundBps: 10_000 }] });
    expect(parseTiers(null)).toEqual(DEFAULT_TIERS);
  });
  it("finds the refund rate by days before arrival, at the boundaries", () => {
    const t = DEFAULT_TIERS.MODERATE;
    expect(refundBpsFor(t, 30)).toBe(10_000);
    expect(refundBpsFor(t, 5)).toBe(10_000);
    expect(refundBpsFor(t, 4)).toBe(5_000);
    expect(refundBpsFor(t, 1)).toBe(5_000);
    expect(refundBpsFor(t, 0)).toBe(0);
    expect(refundBpsFor(t, -2)).toBe(0);
    expect(refundBpsFor(DEFAULT_TIERS.STRICT, 13)).toBe(5_000);
    expect(refundBpsFor(DEFAULT_TIERS.STRICT, 6)).toBe(0);
    expect(refundBpsFor(DEFAULT_TIERS.FLEXIBLE, 1)).toBe(10_000);
    expect(refundBpsFor([], 100)).toBe(0);
  });
  it("counts whole days to the arrival", () => {
    expect(daysBeforeArrival("2027-03-01", "2027-02-24")).toBe(5);
    expect(daysBeforeArrival("2027-03-01", "2027-03-01")).toBe(0);
    expect(daysBeforeArrival("2027-03-01", "2027-03-03")).toBe(-2);
    expect(daysBeforeArrival("2027-04-01", "2027-03-25")).toBe(7); // across the clock change
  });
  it("refunds what was paid above what the policy keeps", () => {
    const tiers = DEFAULT_TIERS.MODERATE;
    // Everything paid, 4 days before: 50 % kept.
    expect(cancellationRefund({ totalCents: 100_000, paidNetCents: 100_000, tiers, daysBefore: 4 })).toEqual({ refundBps: 5000, keepTargetCents: 50_000, keepCents: 50_000, refundCents: 50_000 });
    // A 30 % deposit, 4 days before: the deposit is kept whole, nothing refunded, nothing more asked.
    expect(cancellationRefund({ totalCents: 100_000, paidNetCents: 30_000, tiers, daysBefore: 4 })).toMatchObject({ keepCents: 30_000, refundCents: 0 });
    // The deposit, 10 days before: all refunded.
    expect(cancellationRefund({ totalCents: 100_000, paidNetCents: 30_000, tiers, daysBefore: 10 })).toMatchObject({ keepCents: 0, refundCents: 30_000 });
    // The arrival day: nothing refunded.
    expect(cancellationRefund({ totalCents: 100_000, paidNetCents: 100_000, tiers, daysBefore: 0 })).toMatchObject({ keepCents: 100_000, refundCents: 0 });
    // Rounding: 33,33 % refundable of 100 001 → 33 330 (33 330,33) refundable, 66 671 kept.
    expect(cancellationRefund({ totalCents: 100_001, paidNetCents: 100_001, tiers: [{ days: 0, refundBps: 3333 }], daysBefore: 3 })).toMatchObject({ keepCents: 66_671, refundCents: 33_330 });
    // Nothing paid: nothing to refund.
    expect(cancellationRefund({ totalCents: 100_000, paidNetCents: 0, tiers, daysBefore: 10 }).refundCents).toBe(0);
  });
  it("shares a refund between payments, the most recent first", () => {
    expect(allocateRefund([{ id: "b", refundableCents: 70_000 }, { id: "a", refundableCents: 30_000 }], 80_000)).toEqual({ allocations: [{ id: "b", amountCents: 70_000 }, { id: "a", amountCents: 10_000 }], leftCents: 0 });
    expect(allocateRefund([{ id: "a", refundableCents: 30_000 }], 50_000)).toEqual({ allocations: [{ id: "a", amountCents: 30_000 }], leftCents: 20_000 });
    expect(allocateRefund([{ id: "a", refundableCents: 0 }], 0)).toEqual({ allocations: [], leftCents: 0 });
    expect(() => allocateRefund([], -1)).toThrow(RangeError);
  });
});

describe("parameters", () => {
  const form = (o: Record<string, string> = {}) => {
    const v: Record<string, string> = { enabled: "on", bookingMode: "DEPOSIT", depositPercent: "30", balanceDueDays: "14", requireForConfirmation: "on", servicesEnabled: "on", feePercent: "1,8", feeFixed: "2,50", checkoutMinutes: "30", balanceReminderDays: "3", receiptPrefix: "rc-", cancellationDefault: "STRICT", "tiers.FLEXIBLE": "1:100", "tiers.MODERATE": "5:100, 1:50", "tiers.STRICT": "", ...o };
    return parseSettingsForm((k) => v[k] ?? "", (k) => (k === "displayCurrencies" ? ["EUR", "XXX", "USD"] : []));
  };
  it("parses the form to integers and keeps only known currencies", () => {
    const r = form();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.values).toMatchObject({ depositBps: 3000, feeBps: 180, feeFixedCents: 250, receiptPrefix: "RC-", residentEnabled: false, cancellationDefault: "STRICT", displayCurrencies: ["EUR", "USD"] });
    expect(r.values.cancellationTiers.STRICT).toEqual([]);
    expect(r.values.cancellationTiers.MODERATE).toEqual(DEFAULT_TIERS.MODERATE);
  });
  it("names the fields out of bounds", () => {
    const r = form({ depositPercent: "0,5", balanceDueDays: "91", feePercent: "25", "tiers.MODERATE": "5:120", receiptPrefix: "A B", bookingMode: "X" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.fields.sort()).toEqual(["balanceDueDays", "bookingMode", "depositBps", "feeBps", "receiptPrefix", "tiers.MODERATE"].sort());
  });
  it("writes tiers back as typed", () => {
    expect(tierText(DEFAULT_TIERS.MODERATE)).toBe("5:100, 1:50");
    expect(parseTierText(tierText([{ days: 3, refundBps: 3333 }]))).toEqual([{ days: 3, refundBps: 3333 }]);
    expect(parseTierText("abc")).toBeNull();
  });
  it("defaults without a row; a home's rule wins over the organization's", () => {
    expect(settingsOf(null)).toEqual(DEFAULT_PAYMENT_SETTINGS);
    expect(DEFAULT_PAYMENT_SETTINGS.enabled).toBe(false);
    expect(settingsOf({ depositBps: 5000, displayCurrencies: ["GBP", "?"], cancellationTiers: "bad" })).toMatchObject({ depositBps: 5000, displayCurrencies: ["GBP"], cancellationTiers: DEFAULT_TIERS });
    expect(effectiveMode({ bookingMode: "NONE" }, "FULL")).toBe("FULL");
    expect(effectiveMode({ bookingMode: "DEPOSIT" }, null)).toBe("DEPOSIT");
    expect(effectivePolicy({ cancellationDefault: "MODERATE" }, "STRICT")).toBe("STRICT");
  });
});

describe("reconciliation", () => {
  const base: ReconPayment = { id: "p", status: "SUCCEEDED", purpose: "BOOKING", amountCents: 30_000, refundedCents: 5_000, feeCents: 540, anomaly: null, awaitingBooking: false, pendingRefundCents: 0, failedRefunds: 0, journal: { received: 30_000, fee: 540, refunded: -5_000 } };
  it("expects the journal to mirror the payment", () => {
    expect(expectedJournal(base)).toEqual({ received: 30_000, fee: 540, refunded: -5_000 });
    expect(expectedJournal({ ...base, status: "FAILED", refundedCents: 0 })).toEqual({ received: 0, fee: 0, refunded: -0 });
    expect(paymentIssues(base)).toEqual([]);
  });
  it("flags differences, anomalies, a missing booking and refunds in trouble", () => {
    expect(paymentIssues({ ...base, journal: { ...base.journal, refunded: 0 } })).toEqual(["JOURNAL_MISMATCH"]);
    expect(paymentIssues({ ...base, anomaly: "AMOUNT_MISMATCH" })).toEqual(["ANOMALY"]);
    expect(paymentIssues({ ...base, awaitingBooking: true, journal: { received: 0, fee: 0, refunded: 0 } })).toEqual(["BOOKING_MISSING"]);
    expect(paymentIssues({ ...base, pendingRefundCents: 100, failedRefunds: 1 })).toEqual(["REFUND_PENDING", "REFUND_FAILED"]);
  });
  it("compares a booking's payments with what is due", () => {
    const p = { mode: "DEPOSIT" as const, totalCents: 100_000, depositCents: 30_000, balanceDueOn: "2027-02-15" };
    expect(bookingIssue({ bookingId: "b", status: "CONFIRMED", plan: p, paidNetCents: 30_000, policyKeepCents: null }, "2027-02-16")).toEqual({ expectedCents: 100_000, paidCents: 30_000, dueCents: 70_000, issue: "OVERDUE" });
    expect(bookingIssue({ bookingId: "b", status: "CONFIRMED", plan: p, paidNetCents: 100_000, policyKeepCents: null }, "2027-02-16").issue).toBeNull();
    expect(bookingIssue({ bookingId: "b", status: "CONFIRMED", plan: p, paidNetCents: 100_500, policyKeepCents: null }, "2027-02-16").issue).toBe("OVERPAID");
    expect(bookingIssue({ bookingId: "b", status: "CANCELLED", plan: p, paidNetCents: 30_000, policyKeepCents: 0 }, "2027-02-16").issue).toBe("CANCELLED_TO_REFUND");
    expect(bookingIssue({ bookingId: "b", status: "CANCELLED", plan: p, paidNetCents: 30_000, policyKeepCents: 30_000 }, "2027-02-16").issue).toBeNull();
  });
  it("posts provider fees as the organization's cost, and no cash movement into an owner's net", () => {
    expect(sigmaEffect("PAYMENT_FEE", 540)).toBe(-540);
    for (const a of ["PAYMENT_RECEIVED", "PAYMENT_REFUNDED", "PAYMENT_FEE"] as const) expect(ownerEffect(a, 1000)).toBe(0);
    expect(sigmaEffect("PAYMENT_RECEIVED", 1000)).toBe(0);
  });
});

describe("providers", () => {
  const SECRET = "test-secret-0123456789abcdefghijklmnop";
  const sim = new SimulatedPaymentProvider(SECRET);
  const origin = "http://localhost:3100";

  it("is disabled by default; the simulation is refused in production unless allowed; CMI and the link are not implemented", () => {
    expect(createPaymentsProvider({}).name).toBe("disabled");
    expect(createPaymentsProvider({}).configured).toBe(false);
    expect(createPaymentsProvider({ PAYMENTS_PROVIDER: "simulated", BETTER_AUTH_SECRET: SECRET }).name).toBe("simulated");
    expect(createPaymentsProvider({ PAYMENTS_PROVIDER: "simulated", BETTER_AUTH_SECRET: SECRET, NODE_ENV: "production" }).configured).toBe(false);
    expect(createPaymentsProvider({ PAYMENTS_PROVIDER: "simulated", BETTER_AUTH_SECRET: SECRET, NODE_ENV: "production", PAYMENTS_ALLOW_SIMULATED: "1" }).configured).toBe(true);
    expect(createPaymentsProvider({ PAYMENTS_PROVIDER: "simulated" }).configured).toBe(false);
    for (const p of ["cmi", "international"]) {
      const x = createPaymentsProvider({ PAYMENTS_PROVIDER: p });
      expect(x.configured).toBe(false);
      expect(x.notice).toMatch(/pas encore/);
    }
  });

  it("signs its page: a changed amount, return address or expired link is refused", async () => {
    const c = await sim.createPayment({ paymentId: "p1", amountCents: 30_000, currency: "MAD", description: "Séjour", locale: "fr", payer: {}, returnUrl: `${origin}/paiement/retour/p1?k=abc`, callbackUrl: `${origin}/api/payments/callback/simulated`, baseUrl: origin });
    const q = Object.fromEntries(new URL(c.redirectUrl).searchParams);
    expect(q.ref).toBe(c.providerRef);
    expect(sim.verifyPage(q)).toMatchObject({ amountCents: 30_000, return: "/paiement/retour/p1?k=abc" });
    expect(sim.verifyPage({ ...q, amount: "1" })).toBeNull();
    expect(sim.verifyPage({ ...q, return: "https://evil.example/x" })).toBeNull();
    expect(sim.verifyPage(q, new Date(Date.now() + 2 * 3_600_000))).toBeNull();
    const evil = sim.signPage({ ...q, return: "//evil.example/paiement/retour/x" } as never);
    expect(sim.verifyPage(evil)).toBeNull();
  });

  it("verifies its callbacks: signature, freshness, origin, body", () => {
    const cb = sim.callbackFor({ ref: "sim_abcdefghijklmnopqrstuv", amountCents: 30_000, currency: "MAD" }, "SUCCEEDED");
    const e = sim.verifyCallback({ rawBody: cb.body, headers: cb.headers, selfOrigin: origin });
    expect(e).toMatchObject({ providerRef: "sim_abcdefghijklmnopqrstuv", status: "SUCCEEDED", amountCents: 30_000, currency: "MAD", methodLabel: "Carte bancaire (simulation)" });
    const code = (f: () => unknown) => {
      try {
        f();
        return null;
      } catch (x) {
        return (x as PaymentError).code;
      }
    };
    expect(code(() => sim.verifyCallback({ rawBody: cb.body.replace("30000", "30001"), headers: cb.headers, selfOrigin: origin }))).toBe("BAD_SIGNATURE");
    expect(code(() => sim.verifyCallback({ rawBody: cb.body, headers: new Headers(), selfOrigin: origin }))).toBe("BAD_SIGNATURE");
    expect(code(() => sim.verifyCallback({ rawBody: cb.body, headers: cb.headers, selfOrigin: origin, now: new Date(Date.now() + 600_000) }))).toBe("BAD_SIGNATURE");
    const h = new Headers(cb.headers);
    h.set("origin", "https://evil.example");
    expect(code(() => sim.verifyCallback({ rawBody: cb.body, headers: h, selfOrigin: origin }))).toBe("BAD_ORIGIN");
    // Another environment's secret signs nothing here.
    const other = new SimulatedPaymentProvider("another-secret-0123456789abcdef");
    const forged = other.callbackFor({ ref: "sim_abcdefghijklmnopqrstuv", amountCents: 30_000, currency: "MAD" }, "SUCCEEDED");
    expect(code(() => sim.verifyCallback({ rawBody: forged.body, headers: forged.headers, selfOrigin: origin }))).toBe("BAD_SIGNATURE");
    const junk = "{not json";
    expect(code(() => sim.verifyCallback({ rawBody: junk, headers: new Headers({ [SIMULATED_SIGNATURE_HEADER]: sim.signCallback(junk) }), selfOrigin: origin }))).toBe("BAD_REQUEST");
  });
});

describe("receipt PDF", () => {
  it("prints the number, the amount, the refunds and no card data", async () => {
    const bytes = await renderReceiptPdf(
      { organization: { name: "Org Test", legalName: "Org Test SARL", ice: "001234567000089" }, number: "RC-000042", date: "12/01/2027", payerName: "Camille Martin", object: "séjour du 01/03/2027 au 04/03/2027", part: "DEPOSIT", amountCents: 30_000, methodLabel: "Carte bancaire (simulation)", providerRef: "sim_x", refunds: [{ date: "13/01/2027", amountCents: 5_000 }] },
      messages("en").payments.pdf,
      new Date("2027-01-12T10:00:00Z"),
    );
    const text = await pdfText(bytes);
    for (const s of ["Payment receipt", "RC-000042", "300,00 MAD", "Deposit", "- 50,00 MAD", "250,00 MAD", "Org Test SARL"]) expect(text).toContain(s);
  });
});
