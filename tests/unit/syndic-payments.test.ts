import { describe, expect, it } from "vitest";
import { collectionRateBps, ownerAccount, settleAccount } from "@/lib/syndic/payments";
import { daysBetween, reminderDue, validDelays } from "@/lib/syndic/reminders";
import { addDays, madToCents, parseDelays, percentToBps, periodLabel, periodStart, settingsSchema, SYNDIC_DEFAULTS } from "@/lib/syndic/params";

/** V2-5: a copropriétaire's account (payments to the oldest call first), balances, reminders, parameters. */

const debt = (id: string, dueDate: string, amountCents: number, issueDate = "2027-01-01") => ({ id, dueDate, issueDate, amountCents });
const credit = (id: string, date: string, amountCents: number) => ({ id, date, amountCents });

describe("payments settle the oldest call first", () => {
  it("a payment equal to the oldest call pays it, the next stays unpaid", () => {
    const r = settleAccount([debt("q2", "2027-04-30", 100_000), debt("q1", "2027-01-31", 100_000)], [credit("p1", "2027-02-10", 100_000)], "2027-05-15");
    expect(r.debts.map((d) => [d.id, d.state, d.paidCents, d.outstandingCents, d.overdue])).toEqual([
      ["q2", "UNPAID", 0, 100_000, true],
      ["q1", "PAID", 100_000, 0, false],
    ]);
    expect(r.allocations).toEqual([{ creditId: "p1", debtId: "q1", amountCents: 100_000 }]);
    expect(r).toMatchObject({ calledCents: 200_000, creditedCents: 100_000, outstandingCents: 100_000, overdueCents: 100_000, advanceCents: 0, balanceCents: 100_000 });
  });

  it("a partial payment leaves the oldest call partly paid", () => {
    const r = settleAccount([debt("q1", "2027-01-31", 100_000), debt("q2", "2027-04-30", 100_000)], [credit("p1", "2027-02-10", 40_000)], "2027-02-15");
    expect(r.debts[0]).toMatchObject({ state: "PARTIAL", paidCents: 40_000, outstandingCents: 60_000, overdue: true });
    expect(r.debts[1]).toMatchObject({ state: "UNPAID", overdue: false });
    expect(r.overdueCents).toBe(60_000);
  });

  it("a payment spanning several calls, several payments for one call", () => {
    const r = settleAccount([debt("q1", "2027-01-31", 100_000), debt("q2", "2027-04-30", 100_000), debt("q3", "2027-07-31", 100_000)], [credit("p1", "2027-01-20", 150_000), credit("p2", "2027-03-01", 30_000), credit("p3", "2027-03-05", 20_000)], "2027-05-01");
    expect(r.allocations).toEqual([
      { creditId: "p1", debtId: "q1", amountCents: 100_000 },
      { creditId: "p1", debtId: "q2", amountCents: 50_000 },
      { creditId: "p2", debtId: "q2", amountCents: 30_000 },
      { creditId: "p3", debtId: "q2", amountCents: 20_000 },
    ]);
    expect(r.debts.map((d) => d.state)).toEqual(["PAID", "PAID", "UNPAID"]);
    expect(r.overdueCents).toBe(0);
  });

  it("an overpayment is an advance, used by the next call as soon as it is issued", () => {
    const before = settleAccount([debt("q1", "2027-01-31", 100_000)], [credit("p1", "2027-01-10", 130_000)], "2027-02-01");
    expect(before).toMatchObject({ outstandingCents: 0, advanceCents: 30_000, balanceCents: -30_000 });
    const after = settleAccount([debt("q1", "2027-01-31", 100_000), debt("q2", "2027-04-30", 100_000)], [credit("p1", "2027-01-10", 130_000)], "2027-04-01");
    expect(after.debts[1]).toMatchObject({ state: "PARTIAL", paidCents: 30_000, outstandingCents: 70_000 });
    expect(after.advanceCents).toBe(0);
  });

  it("the order things were typed in doesn't matter: credits by date, debts by due date then issue date", () => {
    const a = settleAccount([debt("x", "2027-03-31", 50_000, "2027-03-01"), debt("y", "2027-03-31", 50_000, "2027-02-01")], [credit("late", "2027-04-01", 10_000), credit("early", "2027-01-01", 50_000)], "2027-04-02");
    expect(a.allocations).toEqual([
      { creditId: "early", debtId: "y", amountCents: 50_000 },
      { creditId: "late", debtId: "x", amountCents: 10_000 },
    ]);
  });

  it("nothing due yet is not overdue; due today is not overdue until tomorrow", () => {
    expect(settleAccount([debt("q", "2027-01-31", 1)], [], "2027-01-31").debts[0].overdue).toBe(false);
    expect(settleAccount([debt("q", "2027-01-31", 1)], [], "2027-02-01").debts[0].overdue).toBe(true);
  });

  it("refuses non-positive or fractional amounts", () => {
    expect(() => settleAccount([debt("q", "2027-01-31", 0)], [], "2027-01-01")).toThrow(RangeError);
    expect(() => settleAccount([debt("q", "2027-01-31", 1.5)], [], "2027-01-01")).toThrow(RangeError);
    expect(() => settleAccount([], [credit("p", "2027-01-01", -5)], "2027-01-01")).toThrow(RangeError);
  });
});

describe("an owner's account (items, payments, lots)", () => {
  const items = [
    { id: "i1", lotId: "A", callId: "c1", dueDate: "2027-01-31", issueDate: "2027-01-01", amountCents: 60_000 },
    { id: "i2", lotId: "B", callId: "c1", dueDate: "2027-01-31", issueDate: "2027-01-01", amountCents: 40_000 },
    { id: "i3", lotId: "A", callId: "c2", dueDate: "2027-04-30", issueDate: "2027-04-01", amountCents: 60_000 },
    { id: "i4", lotId: "B", callId: "c2", dueDate: "2027-04-30", issueDate: "2027-04-01", amountCents: 40_000 },
  ];

  it("cancelled payments are ignored; balances per lot", () => {
    const r = ownerAccount(items, [{ id: "p1", receivedOn: "2027-01-15", amountCents: 100_000, cancelled: false }, { id: "p2", receivedOn: "2027-04-15", amountCents: 100_000, cancelled: true }], "2027-05-10");
    expect(r.balanceCents).toBe(100_000);
    expect(r.byLot.get("A")).toEqual({ outstandingCents: 60_000, overdueCents: 60_000 });
    expect(r.byLot.get("B")).toEqual({ outstandingCents: 40_000, overdueCents: 40_000 });
  });

  it("a negative item (regularisation credit) pays the open calls like a payment; a zero item is ignored", () => {
    const r = ownerAccount([...items, { id: "reg", lotId: "A", callId: "c3", dueDate: "2027-05-31", issueDate: "2027-05-01", amountCents: -25_000 }, { id: "zero", lotId: "B", callId: "c3", dueDate: "2027-05-31", issueDate: "2027-05-01", amountCents: 0 }], [{ id: "p1", receivedOn: "2027-01-15", amountCents: 100_000, cancelled: false }], "2027-05-10");
    expect(r.calledCents).toBe(200_000);
    expect(r.creditedCents).toBe(125_000);
    expect(r.balanceCents).toBe(75_000);
    expect(r.debts.find((d) => d.id === "i3")).toMatchObject({ paidCents: 25_000, state: "PARTIAL" });
    expect(r.debts.some((d) => d.id === "zero" || d.id === "reg")).toBe(false);
  });

  it("everything paid: balance zero, no overdue", () => {
    const r = ownerAccount(items, [{ id: "p", receivedOn: "2027-01-10", amountCents: 200_000, cancelled: false }], "2027-12-31");
    expect(r).toMatchObject({ balanceCents: 0, outstandingCents: 0, overdueCents: 0, advanceCents: 0 });
  });

  it("collection rate among the calls already due", () => {
    expect(collectionRateBps(0, 0)).toBe(10_000);
    expect(collectionRateBps(1_000_000, 250_000)).toBe(7_500);
    expect(collectionRateBps(3, 1)).toBe(6_666);
    expect(collectionRateBps(100, 200)).toBe(0);
  });
});

describe("reminders (relances)", () => {
  const delays = [15, 45, 90];

  it("nothing overdue, or not late enough: no reminder", () => {
    expect(reminderDue([], delays, [], "2027-03-01")).toBeNull();
    expect(reminderDue([{ dueDate: "2027-01-31", outstandingCents: 0 }], delays, [], "2027-06-01")).toBeNull();
    expect(reminderDue([{ dueDate: "2027-01-31", outstandingCents: 5 }], delays, [], "2027-02-14")).toBeNull();
  });

  it("level 1 from the first delay, from the oldest unpaid call, for everything overdue", () => {
    const r = reminderDue([{ dueDate: "2027-04-30", outstandingCents: 100_000 }, { dueDate: "2027-01-31", outstandingCents: 30_000 }], delays, [], "2027-05-05");
    expect(r).toEqual({ level: 3, oldestDueDate: "2027-01-31", amountDueCents: 130_000, daysLate: 94 });
    expect(reminderDue([{ dueDate: "2027-01-31", outstandingCents: 30_000 }], delays, [], "2027-02-15")).toMatchObject({ level: 1, daysLate: 15 });
  });

  it("not sent twice at the same level for the same oldest call; the next level later", () => {
    const items = [{ dueDate: "2027-01-31", outstandingCents: 30_000 }];
    const sent = [{ level: 1, oldestDueDate: "2027-01-31" }];
    expect(reminderDue(items, delays, sent, "2027-03-01")).toBeNull();
    expect(reminderDue(items, delays, sent, "2027-03-17")).toMatchObject({ level: 2 });
    expect(reminderDue(items, delays, [...sent, { level: 3, oldestDueDate: "2027-01-31" }], "2027-03-17")).toBeNull();
  });

  it("once the oldest call is paid, the next unpaid one starts its own levels", () => {
    const sent = [{ level: 2, oldestDueDate: "2027-01-31" }];
    expect(reminderDue([{ dueDate: "2027-04-30", outstandingCents: 1 }], delays, sent, "2027-05-20")).toMatchObject({ level: 1, oldestDueDate: "2027-04-30" });
  });

  it("delays: 1 to 5 increasing whole days", () => {
    expect(validDelays([15, 45, 90])).toBe(true);
    expect(validDelays([0])).toBe(true);
    expect(validDelays([])).toBe(false);
    expect(validDelays([30, 30])).toBe(false);
    expect(validDelays([45, 15])).toBe(false);
    expect(validDelays([1, 2, 3, 4, 5, 6])).toBe(false);
    expect(() => reminderDue([], [], [], "2027-01-01")).toThrow(RangeError);
    expect(daysBetween("2027-01-31", "2027-03-01")).toBe(29);
  });
});

describe("parameters", () => {
  it("defaults pass the schema", () => {
    expect(settingsSchema.safeParse({ ...SYNDIC_DEFAULTS, reminderDelaysDays: [...SYNDIC_DEFAULTS.reminderDelaysDays] }).success).toBe(true);
    expect(settingsSchema.safeParse({ ...SYNDIC_DEFAULTS, reminderDelaysDays: [...SYNDIC_DEFAULTS.reminderDelaysDays], callsPerYear: 5 }).success).toBe(false);
  });

  it("percent, amounts and delays typed in forms", () => {
    expect(percentToBps("5")).toBe(500);
    expect(percentToBps("66,67")).toBe(6667);
    expect(percentToBps("50 %")).toBe(5000);
    expect(percentToBps("101")).toBeNull();
    expect(percentToBps("abc")).toBeNull();
    expect(madToCents("1 234,50")).toBe(123_450);
    expect(madToCents("1234.5")).toBe(123_450);
    expect(madToCents("0")).toBeNull();
    expect(madToCents("0", { allowZero: true })).toBe(0);
    expect(madToCents("-10")).toBeNull();
    expect(madToCents("-10", { allowNegative: true })).toBe(-1000);
    expect(madToCents("12,345")).toBeNull();
    expect(parseDelays("15, 45, 90")).toEqual([15, 45, 90]);
    expect(parseDelays("45 15")).toBeNull();
  });

  it("period labels and starts", () => {
    expect(periodLabel(2027, 4, 2)).toBe("T2 2027");
    expect(periodLabel(2027, 2, 1)).toBe("S1 2027");
    expect(periodLabel(2027, 12, 3)).toBe("03/2027");
    expect(periodLabel(2027, 1, 1)).toBe("2027");
    expect(periodLabel(2027, 3, 3)).toBe("P3 2027");
    expect(periodStart(2027, 4, 3)).toBe("2027-07-01");
    expect(periodStart(2027, 12, 12)).toBe("2027-12-01");
    expect(periodStart(2027, 6, 2)).toBe("2027-03-01");
    expect(addDays("2027-01-31", 30)).toBe("2027-03-02");
  });
});
