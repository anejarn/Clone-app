import { describe, expect, it } from "vitest";
import { approvalThreshold, needsOwnerApproval, validationGate } from "@/lib/quality/approval";
import { computeSplit, introNightsByMonth, partsTotal, PART_KEYS, type SplitInput, type SplitTerms } from "@/lib/finance/split";
import { assembleStatement, parseStayIntro, type StatementEntryInput, type StatementInput, type StayIntro } from "@/lib/finance/statement";
import { introSentence, introStayNote } from "@/lib/finance/statement-pdf";
import { commissionBpsOn, introProblem, mandateTerms } from "@/lib/quality/mandate";
import { prng } from "../support/prng";

/**
 * « Offre propriétaires fondateurs »: a mandate's introductory commission (here 15 % up to 31/03/2027 included, then
 * the normal 20 %; both typed per mandate, never constants). Which nights get it follows the rule that puts a stay in
 * months: night by night (NIGHTS), or the departure date (CHECKOUT). Every amount below is worked out by hand.
 * Also: the threshold of the owner's approval of expenses (the owner's own, else the organization's default).
 */

const intro = { commissionBps: 1500, endsOn: "2027-03-31" };
const managed: SplitTerms = { managementType: "MANAGED", commissionBps: 2000, cleaningBeneficiary: "SIGMA", commissionBase: "NET_EXCL_CLEANING", allocation: "NIGHTS", platformFeeBps: 0, intro };
const stay = (checkIn: string, checkOut: string, totalCents: number, over: Partial<SplitInput> = {}): SplitInput => ({ source: "DIRECT", status: "CONFIRMED", channelBlock: false, checkIn, checkOut, totalCents, cleaningFeeCents: 30_000, platformAmount: null, ...over });

function expectInvariants(s: ReturnType<typeof computeSplit>) {
  expect(partsTotal(s)).toBe(s.grossCents);
  for (const k of PART_KEYS) {
    expect(s[k]).toBeGreaterThanOrEqual(0);
    expect(s.months.reduce((t, m) => t + m[k], 0)).toBe(s[k]);
    for (const m of s.months) expect(m[k]).toBeGreaterThanOrEqual(0);
  }
  for (const m of s.months) expect(partsTotal(m)).toBe(m.grossCents);
  expect(s.months.reduce((t, m) => t + m.grossCents, 0)).toBe(s.grossCents);
  expect(s.months.reduce((t, m) => t + (m.introNights ?? 0), 0)).toBe(s.introNights);
  expect(s.sigmaTotalCents + s.ownerTotalCents + s.platformFeeCents).toBe(s.grossCents);
}

describe("introductory commission, night by night (NIGHTS)", () => {
  it("a stay whose last night is the offer's last day: 15 % of the rent", () => {
    // 29, 30, 31 March; 3 300 MAD with 300 of cleaning → rent 3 000; 15 % = 450.
    const s = computeSplit(stay("2027-03-29", "2027-04-01", 330_000), managed);
    expect(s).toMatchObject({ status: "COMPLETE", commissionBaseCents: 300_000, commissionCents: 45_000, ownerShareCents: 255_000, cleaningSigmaCents: 30_000, introNights: 3, introBaseCents: 300_000, introCommissionCents: 45_000 });
    expect(s.months).toEqual([{ month: "2027-03", nights: 3, introNights: 3, grossCents: 330_000, platformFeeCents: 0, cleaningSigmaCents: 30_000, cleaningOwnerCents: 0, commissionCents: 45_000, ownerShareCents: 255_000, sigmaRentalCents: 0 }]);
    expectInvariants(s);
  });

  it("a stay starting the first normal day: 20 %, exactly the split without an offer", () => {
    const s = computeSplit(stay("2027-04-01", "2027-04-04", 330_000), managed);
    expect(s).toMatchObject({ commissionCents: 60_000, ownerShareCents: 240_000, introNights: 0, introBaseCents: 0, introCommissionCents: 0 });
    expect(s).toEqual(computeSplit(stay("2027-04-01", "2027-04-04", 330_000), { ...managed, intro: null }));
    expect(s.months[0]).not.toHaveProperty("introNights");
    expectInvariants(s);
  });

  it("a stay across the end: each band at its own rate, each month with its own nights' rate", () => {
    // 30, 31 March (15 %) and 1, 2 April (20 %); 4 300 MAD, 300 of cleaning → rent 4 000, 2 000 per band.
    const s = computeSplit(stay("2027-03-30", "2027-04-03", 430_000), managed);
    expect(s).toMatchObject({ commissionBaseCents: 400_000, commissionCents: 30_000 + 40_000, ownerShareCents: 330_000, introNights: 2, introBaseCents: 200_000, introCommissionCents: 30_000 });
    expect(s.months).toEqual([
      { month: "2027-03", nights: 2, introNights: 2, grossCents: 215_000, platformFeeCents: 0, cleaningSigmaCents: 15_000, cleaningOwnerCents: 0, commissionCents: 30_000, ownerShareCents: 170_000, sigmaRentalCents: 0 },
      { month: "2027-04", nights: 2, introNights: 0, grossCents: 215_000, platformFeeCents: 0, cleaningSigmaCents: 15_000, cleaningOwnerCents: 0, commissionCents: 40_000, ownerShareCents: 160_000, sigmaRentalCents: 0 },
    ]);
    expectInvariants(s);
  });

  it("an end in the middle of a month: the same month carries both rates", () => {
    // 14, 15 March at 15 %, 16, 17 at 20 %.
    const s = computeSplit(stay("2027-03-14", "2027-03-18", 430_000), { ...managed, intro: { commissionBps: 1500, endsOn: "2027-03-15" } });
    expect(s).toMatchObject({ commissionCents: 70_000, ownerShareCents: 330_000, introNights: 2 });
    expect(s.months).toHaveLength(1);
    expect(s.months[0]).toMatchObject({ month: "2027-03", nights: 4, introNights: 2, commissionCents: 70_000, ownerShareCents: 330_000 });
    expectInvariants(s);
  });

  it("uneven bands and centimes: largest remainder for the bands, commercial rounding per band", () => {
    // 31 March | 1, 2 April; rent 1 000,01 MAD → bands 333,34 and 666,67; 15 % of 333,34 = 50,00 (50,001); 20 % of 666,67 = 133,33 (133,334).
    const s = computeSplit(stay("2027-03-31", "2027-04-03", 100_001, { cleaningFeeCents: 0 }), managed);
    expect(s).toMatchObject({ commissionCents: 5_000 + 13_333, ownerShareCents: 100_001 - 18_333, introNights: 1, introBaseCents: 33_334, introCommissionCents: 5_000 });
    expect(s.months.map((m) => [m.month, m.introNights, m.commissionCents, m.ownerShareCents])).toEqual([
      ["2027-03", 1, 5_000, 28_334],
      ["2027-04", 0, 13_333, 53_334],
    ]);
    expectInvariants(s);
  });

  it("platform fees and a commission on the gross: the base is cut in bands like the rent", () => {
    // Airbnb 10 %: G 4 300, F 430, C 300, rent 3 570; base (gross excl. cleaning) 4 000 → 2 000 per band.
    const s = computeSplit(stay("2027-03-30", "2027-04-03", 430_000, { source: "AIRBNB" }), { ...managed, commissionBase: "GROSS_EXCL_CLEANING", platformFeeBps: 1000 });
    expect(s).toMatchObject({ platformFeeCents: 43_000, commissionBaseCents: 400_000, commissionCents: 70_000, ownerShareCents: 357_000 - 70_000, introNights: 2 });
    expectInvariants(s);
  });

  it("« gestion à distance » at 15 % with an offer at 10 %: cleaning stays the owner's", () => {
    const t = mandateTerms("REMOTE_MANAGEMENT", { defaultCommissionBps: 2000, remoteCommissionBps: 1500 });
    const terms: SplitTerms = { ...managed, commissionBps: t.commissionBps, cleaningBeneficiary: t.cleaningFeeBeneficiary ?? "SIGMA", intro: { commissionBps: 1000, endsOn: "2027-03-31" } };
    const s = computeSplit(stay("2027-03-30", "2027-04-03", 430_000), terms);
    // 10 % of 2 000 + 15 % of 2 000.
    expect(s).toMatchObject({ cleaningOwnerCents: 30_000, cleaningSigmaCents: 0, commissionCents: 20_000 + 30_000, ownerShareCents: 350_000, ownerTotalCents: 380_000, sigmaTotalCents: 50_000 });
    expect(computeSplit(stay("2027-04-10", "2027-04-13", 330_000), terms)).toMatchObject({ commissionCents: 45_000, introNights: 0 });
    expect(computeSplit(stay("2027-03-10", "2027-03-13", 330_000), terms)).toMatchObject({ commissionCents: 30_000, introNights: 3 });
    expectInvariants(s);
  });

  it("no offer (absent or null): nothing changes", () => {
    const { intro: _none, ...plain } = managed;
    const a = computeSplit(stay("2027-03-30", "2027-04-03", 430_000), plain);
    expect(a).toMatchObject({ commissionCents: 80_000, ownerShareCents: 320_000, introNights: 0 });
    expect(computeSplit(stay("2027-03-30", "2027-04-03", 430_000), { ...plain, intro: null })).toEqual(a);
    for (const m of a.months) expect(m).not.toHaveProperty("introNights");
  });

  it("a sub-let has no commission, hence no offer", () => {
    const sub: SplitTerms = { ...managed, managementType: "SUBLEASE", commissionBps: 0 };
    const s = computeSplit(stay("2027-03-30", "2027-04-03", 430_000), sub);
    expect(s).toMatchObject({ commissionCents: 0, ownerShareCents: 0, sigmaRentalCents: 400_000, cleaningSigmaCents: 30_000, introNights: 0 });
    expect(s).toEqual(computeSplit(stay("2027-03-30", "2027-04-03", 430_000), { ...sub, intro: null }));
    expectInvariants(s);
  });

  it("a stay wholly under the offer equals a split at the introductory rate", () => {
    const a = computeSplit(stay("2027-02-27", "2027-03-03", 512_345), managed);
    const b = computeSplit(stay("2027-02-27", "2027-03-03", 512_345), { ...managed, commissionBps: 1500, intro: null });
    for (const k of PART_KEYS) expect(a[k]).toBe(b[k]);
    expect(a.months.map(({ introNights: _n, ...m }) => m)).toEqual(b.months);
  });
});

describe("introductory commission, by the departure date (CHECKOUT)", () => {
  const terms: SplitTerms = { ...managed, allocation: "CHECKOUT" };
  it("a departure on the offer's last day: the whole stay at 15 %", () => {
    const s = computeSplit(stay("2027-03-28", "2027-03-31", 330_000), terms);
    expect(s).toMatchObject({ commissionCents: 45_000, ownerShareCents: 255_000, introNights: 3 });
    expect(s.months).toEqual([{ month: "2027-03", nights: 3, introNights: 3, grossCents: 330_000, platformFeeCents: 0, cleaningSigmaCents: 30_000, cleaningOwnerCents: 0, commissionCents: 45_000, ownerShareCents: 255_000, sigmaRentalCents: 0 }]);
    expectInvariants(s);
  });

  it("a departure the day after: the whole stay at 20 %, though its nights are in March (it belongs to April)", () => {
    const s = computeSplit(stay("2027-03-29", "2027-04-01", 330_000), terms);
    expect(s).toMatchObject({ commissionCents: 60_000, ownerShareCents: 240_000, introNights: 0 });
    expect(s.months.map((m) => m.month)).toEqual(["2027-04"]);
    expect(s).toEqual(computeSplit(stay("2027-03-29", "2027-04-01", 330_000), { ...terms, intro: null }));
  });
});

describe("introNightsByMonth / commissionBpsOn", () => {
  it("counts the nights up to the last day included, month by month", () => {
    expect(introNightsByMonth("2027-03-30", "2027-04-03", "NIGHTS", "2027-03-31")).toEqual([2, 0]);
    expect(introNightsByMonth("2027-03-30", "2027-04-03", "NIGHTS", "2027-04-01")).toEqual([2, 1]);
    expect(introNightsByMonth("2027-03-30", "2027-04-03", "NIGHTS", "2027-03-29")).toEqual([0, 0]);
    expect(introNightsByMonth("2027-03-30", "2027-04-03", "CHECKOUT", "2027-04-03")).toEqual([4]);
    expect(introNightsByMonth("2027-03-30", "2027-04-03", "CHECKOUT", "2027-04-02")).toEqual([0]);
    expect(() => introNightsByMonth("2027-03-30", "2027-04-03", "NIGHTS", "31/03/2027")).toThrow(RangeError);
  });

  it("the rate of a day", () => {
    expect(commissionBpsOn("2027-03-31", 2000, intro)).toBe(1500);
    expect(commissionBpsOn("2027-04-01", 2000, intro)).toBe(2000);
    expect(commissionBpsOn("2027-01-01", 2000, null)).toBe(2000);
  });

  it("an offer is a rate and a last day, together, not above the commission, not before the start", () => {
    expect(introProblem({ commissionBps: 1500, endsOn: "2027-03-31" }, 2000, "2027-01-01")).toBeNull();
    expect(introProblem({ commissionBps: 2000, endsOn: "2027-01-01" }, 2000, "2027-01-01")).toBeNull();
    expect(introProblem({ commissionBps: 1500, endsOn: null }, 2000, "2027-01-01")).toBe("INCOMPLETE");
    expect(introProblem({ commissionBps: null, endsOn: "2027-03-31" }, 2000, "2027-01-01")).toBe("INCOMPLETE");
    expect(introProblem({ commissionBps: -1, endsOn: "2027-03-31" }, 2000, "2027-01-01")).toBe("RATE");
    expect(introProblem({ commissionBps: 12.5, endsOn: "2027-03-31" }, 2000, "2027-01-01")).toBe("RATE");
    expect(introProblem({ commissionBps: 2001, endsOn: "2027-03-31" }, 2000, "2027-01-01")).toBe("ABOVE_NORMAL");
    expect(introProblem({ commissionBps: 1500, endsOn: "2027-02-30" }, 2000, "2027-01-01")).toBe("DATE");
    expect(introProblem({ commissionBps: 1500, endsOn: "31/03/2027" }, 2000, "2027-01-01")).toBe("DATE");
    expect(introProblem({ commissionBps: 1500, endsOn: "2026-12-31" }, 2000, "2027-01-01")).toBe("BEFORE_START");
  });
});

describe("random stays with an offer", () => {
  it("keep every invariant, and never cost the owner more than the normal rate (to a centime of rounding)", () => {
    const r = prng(20270331);
    for (let i = 0; i < 2_000; i++) {
      const start = Date.UTC(2027, 2, 1) + r.int(0, 60) * 86_400_000;
      const nights = r.int(1, 40);
      const checkIn = new Date(start).toISOString().slice(0, 10);
      const checkOut = new Date(start + nights * 86_400_000).toISOString().slice(0, 10);
      const commissionBps = r.int(0, 10_000);
      const terms: SplitTerms = {
        managementType: "MANAGED",
        commissionBps,
        cleaningBeneficiary: r.pick(["SIGMA", "OWNER"] as const),
        commissionBase: r.pick(["NET_EXCL_CLEANING", "GROSS_EXCL_CLEANING"] as const),
        allocation: r.pick(["NIGHTS", "CHECKOUT"] as const),
        platformFeeBps: r.int(0, 3000),
        intro: { commissionBps: r.int(0, commissionBps), endsOn: new Date(Date.UTC(2027, 2, 1) + r.int(-5, 80) * 86_400_000).toISOString().slice(0, 10) },
      };
      const input = stay(checkIn, checkOut, r.int(1, 20_000_000), { source: r.pick(["DIRECT", "AIRBNB", "BOOKING"]), cleaningFeeCents: r.int(0, 2) === 0 ? null : r.int(0, 500_000) });
      const s = computeSplit(input, terms);
      const normal = computeSplit(input, { ...terms, intro: null });
      expectInvariants(s);
      expect(s.introNights).toBeLessThanOrEqual(nights);
      expect(s.commissionCents).toBeLessThanOrEqual(normal.commissionCents + 1);
      if (s.introNights === 0) expect(s).toEqual(normal);
      expect(computeSplit(input, terms)).toEqual(s);
    }
  });
});

describe("threshold of the owner's approval: the owner's own, else the organization's default", () => {
  it("the owner's value wins, zero included; none anywhere = never asked", () => {
    expect(approvalThreshold(100_000, 50_000)).toBe(100_000);
    expect(approvalThreshold(0, 50_000)).toBe(0);
    expect(approvalThreshold(null, 50_000)).toBe(50_000);
    expect(approvalThreshold(undefined, 50_000)).toBe(50_000);
    expect(approvalThreshold(null, null)).toBeNull();
    expect(approvalThreshold(undefined, undefined)).toBeNull();
    expect(approvalThreshold(20_000, null)).toBe(20_000);
  });

  it("an expense above the default waits for the owner; at the default or below it goes through", () => {
    const t = approvalThreshold(undefined, 50_000);
    expect(needsOwnerApproval({ rebillToOwner: true, amountCents: 50_001 }, t)).toBe(true);
    expect(needsOwnerApproval({ rebillToOwner: true, amountCents: 50_000 }, t)).toBe(false);
    expect(needsOwnerApproval({ rebillToOwner: false, amountCents: 900_000 }, t)).toBe(false);
    expect(validationGate({ rebillToOwner: true, amountCents: 80_000, approvalStatus: "NOT_REQUIRED" }, t)).toMatchObject({ ok: false, ask: true, code: "APPROVAL_REQUIRED" });
    // An owner who set 1 000 MAD is not asked for 800 MAD, whatever the organization's default.
    expect(validationGate({ rebillToOwner: true, amountCents: 80_000, approvalStatus: "NOT_REQUIRED" }, approvalThreshold(100_000, 50_000))).toEqual({ ok: true });
  });
});

describe("the statement says which rate applied, from the journal's own commission entries", () => {
  const branding = { name: "Sigma", legalName: "", legalAddress: "", ice: "", rcNumber: "", taxIdNumber: "", hasLogo: false, eurRateMicros: null };
  const offer: StayIntro = { nights: 2, commissionBps: 1500, normalBps: 2000, endsOn: "2027-03-31", basis: "NIGHTS" };
  const entry = (account: StatementEntryInput["account"], amountCents: number, over: Partial<StatementEntryInput> = {}): StatementEntryInput => ({ kind: "BOOKING", account, period: "2027-03", originPeriod: null, amountCents, listingId: "home", bookingId: "b1", expenseId: null, description: "Séjour", ...over });
  const input = (entries: StatementEntryInput[], month = "2027-03"): StatementInput => ({
    branding,
    owner: { id: "o", name: "Propriétaire" },
    month,
    provisional: false,
    listings: [{ id: "home", title: "Riad", managementType: "MANAGED" }],
    entries,
    bookings: [
      { id: "b1", checkIn: "2027-03-30", checkOut: "2027-04-03", source: "DIRECT", nights: 4, monthNights: { "2027-03": 2, "2027-04": 2 } },
      { id: "b2", checkIn: "2027-03-01", checkOut: "2027-03-04", source: "DIRECT", nights: 3, monthNights: { "2027-03": 3 } },
    ],
    expenses: [],
    previousNetDueCents: 0,
    previousPayoutsCents: 0,
    payouts: [],
    projectedRents: [],
  });

  it("a line carries the offer of its latest commission entry; a line without one is untouched", () => {
    // The stay across the end, as split above: March = 150 cleaning + 300 commission + 1 700 owner.
    const s = assembleStatement(
      input([
        entry("CLEANING_SIGMA", 15_000),
        entry("COMMISSION", 30_000, { intro: offer }),
        entry("OWNER_SHARE", 170_000),
        entry("COMMISSION", 60_000, { bookingId: "b2" }),
        entry("OWNER_SHARE", 240_000, { bookingId: "b2" }),
      ]),
    );
    const [plain, across] = s.listings[0].stays;
    expect(across).toMatchObject({ bookingId: "b1", nightsInMonth: 2, commissionCents: 30_000, ownerShareCents: 170_000, intro: offer });
    expect(plain.bookingId).toBe("b2");
    expect(plain).not.toHaveProperty("intro");
    expect(introSentence(across.intro!)).toBe("Offre de lancement : commission de 15 % jusqu'au 31/03/2027 inclus, puis 20 %. Le taux de lancement s'applique nuit par nuit : un séjour à cheval sur cette date est partagé au prorata de ses nuits.");
    expect(introStayNote(across)).toBe("Séjour du 30/03/2027 au 03/04/2027 : 2 nuits au taux de lancement de 15 %.");
    expect(introStayNote(plain)).toBeNull();
    expect(introSentence({ ...offer, basis: "CHECKOUT", commissionBps: 1250 })).toContain("commission de 12,5 % jusqu'au 31/03/2027 inclus, puis 20 %. Le taux de lancement s'applique aux séjours dont le départ a lieu à cette date ou avant.");
  });

  it("a later correction of the same month replaces it (or removes it); the same month with both rates says how many nights each", () => {
    const corrected = assembleStatement(input([entry("COMMISSION", 30_000, { intro: offer }), entry("OWNER_SHARE", 170_000), entry("COMMISSION", 10_000), entry("OWNER_SHARE", -10_000)]));
    expect(corrected.listings[0].stays[0]).toMatchObject({ commissionCents: 40_000, ownerShareCents: 160_000 });
    expect(corrected.listings[0].stays[0]).not.toHaveProperty("intro");
    const one = assembleStatement(input([entry("COMMISSION", 45_000, { bookingId: "b2", intro: { ...offer, nights: 1, endsOn: "2027-03-01" } }), entry("OWNER_SHARE", 255_000, { bookingId: "b2" })]));
    expect(introStayNote(one.listings[0].stays[0])).toBe("Séjour du 01/03/2027 au 04/03/2027 : 1 nuit au taux de lancement de 15 %, 2 nuits à 20 %.");
  });

  it("an adjustment after closing is its own line, with the rate it was posted with", () => {
    const s = assembleStatement(input([entry("COMMISSION", -10_000, { period: "2027-05", originPeriod: "2027-03", intro: offer }), entry("OWNER_SHARE", 10_000, { period: "2027-05", originPeriod: "2027-03" })], "2027-05"));
    expect(s.listings[0].stays[0]).toMatchObject({ adjustmentOf: "2027-03", commissionCents: -10_000, intro: offer });
    expect(introStayNote(s.listings[0].stays[0])).toBe("Séjour du 30/03/2027 au 03/04/2027 (ajust. 03/2027) : 2 nuits au taux de lancement de 15 %.");
  });

  it("reads a journal entry's JSON defensively", () => {
    expect(parseStayIntro(offer)).toEqual(offer);
    expect(parseStayIntro(null)).toBeNull();
    expect(parseStayIntro({ ...offer, nights: 0 })).toBeNull();
    expect(parseStayIntro({ ...offer, basis: "WEEKS" })).toBeNull();
    expect(parseStayIntro({ ...offer, endsOn: "31/03/2027" })).toBeNull();
    expect(parseStayIntro("15 %")).toBeNull();
  });
});
