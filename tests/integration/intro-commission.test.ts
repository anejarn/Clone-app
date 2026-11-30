import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * « Offre propriétaires fondateurs » and the organization's default approval threshold, through the real server
 * actions and functions:
 * - an associé types a mandate's introductory commission (15 % up to 31/03/2025 included, then the normal 20 %); the
 *   splits computed from then on take it night by night; the statements generated at closing show which rate
 *   applied, in their data and in the PDF's wording;
 * - a closed month and its issued statement never change when the offer is changed afterwards (the terms are kept
 *   on each split; a reapplied booking posts its difference to the open month as an adjustment);
 * - a sub-let has no mandate, hence no offer; the other organization's homes, mandates, splits and thresholds are
 *   untouched and « introuvable » (isolation); owners and agents can't type an offer;
 * - an expense rebilled above the organization's default threshold waits for the owner (PENDING) when the owner set
 *   none; the owner's own threshold wins.
 *
 * Everything happens in two organizations this file creates (TAG), in fixed past months; cleaned at the end like the
 * finances tests (sigma.ledger_reset; the journal's entries stay in this file's organizations).
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const quality = await import("@/app/admin/qualite/actions");
const fin = await import("@/app/admin/finances/actions");
const owner = await import("@/app/proprietaire/actions");
const statements = await import("@/lib/server/finance/statements");
const { saveMandate, listMandates } = await import("@/lib/server/quality/mandates");
const { getBookingFinance } = await import("@/lib/server/finance/bookings");
const { syncBookingFinance } = await import("@/lib/finance/post");
const { renderStatementPdf } = await import("@/lib/finance/statement-pdf");
const { db } = await import("@/lib/server/db");
const { LocalStorage } = await import("@/lib/storage/local");
const { setFileStorage } = await import("@/lib/storage");
const { signedInMember } = await import("./staff");
const { pdfTexts } = await import("../support/pdf-text");

type Authorized = import("@/lib/server/authz").Authorized;
type StatementData = import("@/lib/finance/statement").StatementData;

const TAG = `IC${Date.now()}`;
const M1 = "2025-03";
const M2 = "2025-04";
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const DENIED = /Connectez-vous|Accès refusé|double authentification/;

interface Member {
  headers: Headers;
  actor: Authorized;
  id: string;
}

let storeDir: string;
let org: string;
let otherOrg: string;
let admin: Member;
let agent: Member;
let ownerA: Member;
let ownerB: Member;
let otherAdmin: Member;
let otherOwner: Member;
let home: string;
let sublet: string;
let homeB: string;
let otherHome: string;
let inside: string;
let across: string;
let after: string;

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}

async function member(role: Role, organizationId: string | null, twoFactor = role === "ADMIN" || role === "AGENT"): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  const actor: Authorized = { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId: organizationId ?? "" };
  return { headers: m.headers, actor, id: m.user.id };
}

async function makeHome(organizationId: string, ownerId: string, title: string, over: Record<string, unknown> = {}) {
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const l = await db.listing.create({
    data: { title: `${title} ${TAG}`, description: "x", organizationId, placeId: place.id, ownerId, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 100_000, cleaningFeeCents: 30_000, commissionBps: 2000, ...over },
  });
  return l.id;
}

/** A direct stay written as is (the back-office refuses past dates), then split like any booking write. */
async function stay(organizationId: string, listingId: string, checkIn: string, checkOut: string, totalCents: number) {
  const b = await db.booking.create({
    data: { organizationId, listingId, source: "DIRECT", guestName: "Voyageuse Privée", checkIn: utc(checkIn), checkOut: utc(checkOut), adults: 2, nightlyCents: 100_000, cleaningFeeCents: 30_000, serviceFeeCents: 0, totalCents },
  });
  await syncBookingFinance(db, b.id, { actorId: null });
  return b.id;
}

const financeOf = (bookingId: string) => db.bookingFinance.findUniqueOrThrow({ where: { bookingId } });
const entriesOf = async (bookingId: string, account: "COMMISSION" | "OWNER_SHARE") =>
  (await db.financialEntry.findMany({ where: { bookingId, account }, orderBy: { seq: "asc" }, select: { period: true, originPeriod: true, amountCents: true } })).map((e) => [e.period, e.originPeriod, e.amountCents]);
const mandateForm = (over: Record<string, string> = {}) => form({ type: "FULL_MANAGEMENT", commission: "20", startsOn: "2025-01-01", ...over });

beforeAll(async () => {
  storeDir = await mkdtemp(join(tmpdir(), "sigma-intro-"));
  setFileStorage(new LocalStorage(storeDir));
  org = (await db.organization.create({ data: { name: `Offre ${TAG}`, slug: `intro-${TAG.toLowerCase()}` } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre ${TAG}`, slug: `intro-other-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", org);
  agent = await member("AGENT", org);
  ownerA = await member("OWNER", org);
  ownerB = await member("OWNER", org);
  otherAdmin = await member("ADMIN", otherOrg);
  otherOwner = await member("OWNER", otherOrg);
  home = await makeHome(org, ownerA.id, "Riad fondateur");
  sublet = await makeHome(org, ownerA.id, "Studio sous-loué", { managementType: "SUBLEASE", commissionBps: 0 });
  homeB = await makeHome(org, ownerB.id, "Riad sans offre");
  otherHome = await makeHome(otherOrg, otherOwner.id, "Riad d'ailleurs");
});

beforeEach(() => as(admin.headers));

afterAll(async () => {
  const orgs = [org, otherOrg];
  await db.$transaction([
    db.$queryRaw`SELECT set_config('sigma.ledger_reset', 'on', true)`,
    db.ownerStatement.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.managementMandate.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.ownerSettings.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.expense.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.task.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.booking.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.listing.deleteMany({ where: { organizationId: { in: orgs } } }),
  ]);
  setFileStorage(undefined);
  await rm(storeDir, { recursive: true, force: true });
});

describe("the mandate form", () => {
  it("only an associé of the organization types an offer; the other organization finds nothing", async () => {
    for (const [who, headers] of [["anonymous", new Headers()], ["owner", ownerA.headers], ["agent", agent.headers]] as const) {
      as(headers);
      expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "15", introEndsOn: "2025-03-31" })), who).toEqual({ error: expect.stringMatching(DENIED) });
    }
    as(otherAdmin.headers);
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "15", introEndsOn: "2025-03-31" }))).toEqual({ error: "Bien introuvable." });
    await expect(saveMandate(otherAdmin.actor, home, { type: "FULL_MANAGEMENT", commissionBps: 2000, ownerNameListing: false, startsOn: "2025-01-01", intro: { commissionBps: 0, endsOn: "2025-12-31" } })).rejects.toMatchObject({ status: 404 });
    expect(await db.managementMandate.count({ where: { organizationId: { in: [org, otherOrg] } } })).toBe(0);
  });

  it("refuses half an offer, a rate above the commission, an end before the start; saves a rate and its last day", async () => {
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "15" }))).toEqual({ error: "Offre de lancement : saisissez le taux et le dernier jour ensemble." });
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introEndsOn: "2025-03-31" }))).toEqual({ error: "Offre de lancement : saisissez le taux et le dernier jour ensemble." });
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "quinze", introEndsOn: "2025-03-31" }))).toEqual({ error: "Taux de lancement invalide (en %)." });
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "25", introEndsOn: "2025-03-31" }))).toEqual({ error: "Le taux de lancement ne peut pas dépasser la commission du mandat." });
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "15", introEndsOn: "2024-12-31" }))).toEqual({ error: "L'offre de lancement ne peut pas finir avant le début du mandat." });
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "15", introEndsOn: "2025-02-30" }))).toEqual({ error: "Dernier jour de l'offre de lancement invalide." });
    expect(await db.managementMandate.count({ where: { organizationId: org } })).toBe(0);

    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "15", introEndsOn: "2025-03-31" }))).toMatchObject({ message: expect.any(String) });
    const m = await db.managementMandate.findFirstOrThrow({ where: { listingId: home } });
    expect(m.introCommissionBps).toBe(1500);
    expect(m.introEndsOn?.toISOString().slice(0, 10)).toBe("2025-03-31");
    expect((await db.listing.findUniqueOrThrow({ where: { id: home } })).commissionBps).toBe(2000);
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: org, action: "mandate.created", targetId: m.id } });
    expect(audit.details).toMatchObject({ intro: { from: null, to: { commissionBps: 1500, endsOn: "2025-03-31" } } });
    // What the owner's portal and the team's pages read.
    expect((await listMandates(org, { ownerId: ownerA.id }))[0]).toMatchObject({ commissionBps: 2000, intro: { commissionBps: 1500, endsOn: "2025-03-31" } });
    expect(await listMandates(otherOrg)).toEqual([]);
    // A sub-let has no mandate, hence no offer.
    expect(await quality.saveMandateAction(sublet, {}, mandateForm({ introCommission: "15", introEndsOn: "2025-03-31" }))).toEqual({ error: expect.stringContaining("sous-location") });
  });
});

describe("splits and statements", () => {
  it("each night takes the rate of its date: 15 % up to the last day, 20 % after, a stay across cut by nights", async () => {
    // Rent 3 000 (3 nights): 15 % = 450.
    inside = await stay(org, home, "2025-03-10", "2025-03-13", 330_000);
    // 30, 31 March | 1, 2 April; rent 4 000: 15 % of 2 000 + 20 % of 2 000 = 700.
    across = await stay(org, home, "2025-03-30", "2025-04-03", 430_000);
    // Rent 3 000 at 20 % = 600.
    after = await stay(org, home, "2025-04-10", "2025-04-13", 330_000);
    expect(await financeOf(inside)).toMatchObject({ commissionBps: 2000, introCommissionBps: 1500, commissionCents: 45_000, ownerShareCents: 255_000 });
    expect(await financeOf(across)).toMatchObject({ commissionBps: 2000, introCommissionBps: 1500, commissionCents: 70_000, ownerShareCents: 330_000 });
    expect(await financeOf(after)).toMatchObject({ commissionBps: 2000, introCommissionBps: 1500, commissionCents: 60_000, ownerShareCents: 240_000 });
    expect(await entriesOf(across, "COMMISSION")).toEqual([
      [M1, null, 30_000],
      [M2, null, 40_000],
    ]);
    expect(await entriesOf(across, "OWNER_SHARE")).toEqual([
      [M1, null, 170_000],
      [M2, null, 160_000],
    ]);
    // The rate that applied is kept on the commission entry of the month concerned, and only there.
    expect((await db.financialEntry.findMany({ where: { bookingId: across }, orderBy: { seq: "asc" }, select: { account: true, period: true, intro: true } })).filter((e) => e.intro !== null)).toEqual([
      { account: "COMMISSION", period: M1, intro: { nights: 2, commissionBps: 1500, normalBps: 2000, endsOn: "2025-03-31", basis: "NIGHTS" } },
    ]);
    const view = (await getBookingFinance(org, across))!;
    expect(view).toMatchObject({ introNights: 2, termsOutdated: false, terms: { commissionBps: 2000, intro: { commissionBps: 1500, endsOn: "2025-03-31" } } });
    expect(await getBookingFinance(otherOrg, across)).toBeNull();

    // No mandate, a sub-let, another organization: the plain commission of the home.
    const plain = await stay(org, homeB, "2025-03-10", "2025-03-13", 330_000);
    expect(await financeOf(plain)).toMatchObject({ introCommissionBps: null, introEndsOn: null, commissionCents: 60_000 });
    const sub = await stay(org, sublet, "2025-03-10", "2025-03-13", 330_000);
    expect(await financeOf(sub)).toMatchObject({ managementType: "SUBLEASE", introCommissionBps: null, commissionCents: 0, ownerShareCents: 0, sigmaRentalCents: 300_000 });
    const elsewhere = await stay(otherOrg, otherHome, "2025-03-10", "2025-03-13", 330_000);
    expect(await financeOf(elsewhere)).toMatchObject({ organizationId: otherOrg, introCommissionBps: null, commissionCents: 60_000 });
  });

  it("the statements generated at closing say which rate applied, in their data and in the PDF", async () => {
    expect(await fin.closeMonthAction(M1)).toMatchObject({ message: expect.stringContaining("03/2025 clôturé") });
    const row = await db.ownerStatement.findFirstOrThrow({ where: { organizationId: org, ownerId: ownerA.id, month: M1 } });
    const data = row.data as unknown as StatementData;
    const section = data.listings.find((l) => l.listingId === home)!;
    expect(section.stays.map((s) => [s.checkIn, s.nightsInMonth, s.commissionCents, s.ownerShareCents, s.intro])).toEqual([
      ["2025-03-10", 3, 45_000, 255_000, { commissionBps: 1500, normalBps: 2000, endsOn: "2025-03-31", basis: "NIGHTS", nights: 3 }],
      ["2025-03-30", 2, 30_000, 170_000, { commissionBps: 1500, normalBps: 2000, endsOn: "2025-03-31", basis: "NIGHTS", nights: 2 }],
    ]);
    expect(section.totals).toMatchObject({ commissionCents: 75_000, ownerShareCents: 425_000 });
    expect(data.summary.netDueCents).toBe(425_000);
    const text = pdfTexts(await renderStatementPdf(data, { version: row.version, generatedAt: row.generatedAt })).join(" ");
    expect(text).toContain("Offre de lancement : commission de 15 % jusqu'au 31/03/2025 inclus, puis 20 %.");
    expect(text).toContain("nuit par nuit");
    expect(text).toContain("3 nuits au taux de lancement de 15 %");
    expect(text).toContain("2 nuits au taux de lancement de 15 %");

    // The owner without an offer: no mention at all.
    const b = (await db.ownerStatement.findFirstOrThrow({ where: { organizationId: org, ownerId: ownerB.id, month: M1 } })).data as unknown as StatementData;
    expect(JSON.stringify(b)).not.toContain("intro");
    expect(pdfTexts(await renderStatementPdf(b, { version: 1, generatedAt: row.generatedAt })).join(" ")).not.toContain("lancement");

    // April (open): the across stay's two April nights and the later stay are at 20 %, no offer line.
    const april = (await statements.buildStatement(org, ownerA.id, M2))!.data.listings.find((l) => l.listingId === home)!;
    expect(april.stays.map((s) => [s.checkIn, s.nightsInMonth, s.commissionCents, s.intro])).toEqual([
      ["2025-03-30", 2, 40_000, undefined],
      ["2025-04-10", 3, 60_000, undefined],
    ]);
    // Another organization reads none of it.
    expect(await statements.buildStatement(otherOrg, ownerA.id, M1)).toBeNull();
    expect(await statements.statementDetail({ userId: otherOwner.id, role: "OWNER", organizationId: otherOrg }, row.id)).toBeNull();
    expect(await statements.statementDetail({ userId: ownerB.id, role: "OWNER", organizationId: org }, row.id)).toBeNull();
  });

  it("changing the offer afterwards changes neither the closed month nor its issued statement", async () => {
    const before = await db.financialEntry.findMany({ where: { organizationId: org, period: M1 }, orderBy: { seq: "asc" }, select: { id: true, amountCents: true, account: true } });
    const issued = await db.ownerStatement.findFirstOrThrow({ where: { organizationId: org, ownerId: ownerA.id, month: M1 } });
    const kept = await financeOf(inside);
    // The offer is removed from the mandate.
    expect(await quality.saveMandateAction(home, {}, mandateForm())).toMatchObject({ message: expect.any(String) });
    expect(await db.managementMandate.findFirstOrThrow({ where: { listingId: home } })).toMatchObject({ introCommissionBps: null, introEndsOn: null });
    // Any later write of the bookings keeps the terms of their split: nothing is posted.
    for (const id of [inside, across, after]) expect((await syncBookingFinance(db, id, { actorId: admin.id }))?.written).toBe(0);
    expect(await financeOf(inside)).toMatchObject({ introCommissionBps: 1500, commissionCents: 45_000, version: kept.version });
    expect((await getBookingFinance(org, inside))!.termsOutdated).toBe(true);
    expect(await statements.generateStatement(admin.actor, ownerA.id, M1)).toEqual({ status: "unchanged", id: issued.id, version: issued.version });

    // « Réappliquer les conditions du bien » on a March stay: 20 % now; March is closed, so the difference (150 MAD)
    // goes to the open month as an adjustment — March's rows and its statement are what they were.
    expect(await fin.reapplyTermsAction(inside)).toMatchObject({ message: expect.any(String) });
    expect(await financeOf(inside)).toMatchObject({ introCommissionBps: null, commissionCents: 60_000, ownerShareCents: 240_000 });
    const entries = await entriesOf(inside, "COMMISSION");
    expect(entries[0]).toEqual([M1, null, 45_000]);
    expect(entries).toHaveLength(2);
    expect(entries[1][1]).toBe(M1);
    expect(entries[1][0]).not.toBe(M1);
    expect(entries[1][2]).toBe(15_000);
    expect(await db.financialEntry.findMany({ where: { organizationId: org, period: M1 }, orderBy: { seq: "asc" }, select: { id: true, amountCents: true, account: true } })).toEqual(before);
    expect(await statements.generateStatement(admin.actor, ownerA.id, M1)).toEqual({ status: "unchanged", id: issued.id, version: issued.version });
    const still = await db.ownerStatement.findMany({ where: { organizationId: org, ownerId: ownerA.id, month: M1 } });
    expect(still).toHaveLength(1);
    expect(still[0].dataHash).toBe(issued.dataHash);

    // A new offer is taken by the stays split from then on only.
    expect(await quality.saveMandateAction(home, {}, mandateForm({ introCommission: "10", introEndsOn: "2025-05-31" }))).toMatchObject({ message: expect.any(String) });
    const later = await stay(org, home, "2025-05-30", "2025-06-02", 330_000);
    // 30, 31 May at 10 % of 2 000, 1 June at 20 % of 1 000.
    expect(await financeOf(later)).toMatchObject({ introCommissionBps: 1000, commissionCents: 20_000 + 20_000, ownerShareCents: 260_000 });
    expect(await financeOf(after)).toMatchObject({ introCommissionBps: 1500, commissionCents: 60_000 });
  });
});

describe("the organization's default approval threshold", () => {
  const expense = (listingId: string, amount: string, description: string) => fin.createExpenseAction({}, form({ listingId, date: "2025-05-05", category: "REPAIR", description, amount, paidBy: "SIGMA", rebillToOwner: "on" }));
  const settings = (over: Record<string, string> = {}) => form({ fullCommission: "20", remoteCommission: "15", noticeDays: "30", alertBelow: "70", dropPoints: "10", ...over });

  it("without a default, an owner who set no threshold is never asked", async () => {
    const e = await expense(homeB, "900", "Serrure");
    expect((await fin.validateExpenseAction(e.id!)).message).toContain("passée au journal");
  });

  it("is a parameter of the organization, typed by an associé only", async () => {
    for (const h of [agent.headers, ownerB.headers]) {
      as(h);
      expect(await quality.saveQualitySettingsAction({}, settings({ approvalDefault: "1" }))).toEqual({ error: expect.stringMatching(DENIED) });
    }
    as(admin.headers);
    expect(await quality.saveQualitySettingsAction({}, settings({ approvalDefault: "cinq cents" }))).toEqual({ error: "Seuil de validation des dépenses invalide (montant en dirhams)." });
    expect(await quality.saveQualitySettingsAction({}, settings({ approvalDefault: "500" }))).toMatchObject({ message: "Paramètres enregistrés." });
    expect((await db.organization.findUniqueOrThrow({ where: { id: org } })).expenseApprovalDefaultCents).toBe(50_000);
    expect((await db.organization.findUniqueOrThrow({ where: { id: otherOrg } })).expenseApprovalDefaultCents).toBeNull();
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: org, action: "organization.quality_settings_updated" }, orderBy: { createdAt: "desc" } });
    expect(audit.details).toMatchObject({ from: { expenseApprovalDefaultCents: null }, to: { expenseApprovalDefaultCents: 50_000 } });
  });

  it("an expense above the default waits for the owner; at the default it is posted; the owner decides", async () => {
    const at = await expense(homeB, "500", "Robinet");
    expect((await fin.validateExpenseAction(at.id!)).message).toContain("passée au journal");
    const above = await expense(homeB, "500,01", "Chauffe-eau");
    expect((await fin.validateExpenseAction(above.id!)).message).toContain("attend sa validation");
    expect(await db.expense.findUniqueOrThrow({ where: { id: above.id! } })).toMatchObject({ status: "DRAFT", approvalStatus: "PENDING" });
    expect(await db.financialEntry.count({ where: { expenseId: above.id! } })).toBe(0);
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: org, action: "expense.approval_requested", targetId: above.id! } });
    expect(audit.details).toMatchObject({ amountCents: 50_001, thresholdCents: 50_000, thresholdFrom: "organization" });
    // Only that owner decides.
    for (const h of [ownerA.headers, otherOwner.headers]) {
      as(h);
      expect(await owner.decideExpenseAction(above.id!, true, {}, form())).toEqual({ error: "Dépense introuvable." });
    }
    as(ownerB.headers);
    expect(await owner.decideExpenseAction(above.id!, true, {}, form())).toMatchObject({ message: "Dépense validée." });
    expect(await db.expense.findUniqueOrThrow({ where: { id: above.id! } })).toMatchObject({ status: "VALIDATED", approvalStatus: "APPROVED" });
  });

  it("the owner's own threshold wins over the default, higher or lower", async () => {
    as(ownerB.headers);
    expect(await owner.saveOwnerSettingsAction({}, form({ threshold: "1000", residency: "RESIDENT" }))).toMatchObject({ message: "Réglages enregistrés." });
    as(admin.headers);
    const under = await expense(homeB, "800", "Peinture");
    expect((await fin.validateExpenseAction(under.id!)).message).toContain("passée au journal");
    const over = await expense(homeB, "1200", "Climatiseur");
    expect((await fin.validateExpenseAction(over.id!)).message).toContain("attend sa validation");
    expect((await db.auditLog.findFirstOrThrow({ where: { organizationId: org, action: "expense.approval_requested", targetId: over.id! } })).details).toMatchObject({ thresholdCents: 100_000, thresholdFrom: "owner" });
    as(ownerB.headers);
    expect(await owner.saveOwnerSettingsAction({}, form({ threshold: "100", residency: "RESIDENT" }))).toMatchObject({ message: "Réglages enregistrés." });
    as(admin.headers);
    const small = await expense(homeB, "150", "Ampoules");
    expect((await fin.validateExpenseAction(small.id!)).message).toContain("attend sa validation");
    // An empty threshold gives the default back.
    as(ownerB.headers);
    expect(await owner.saveOwnerSettingsAction({}, form({ threshold: "", residency: "RESIDENT" }))).toMatchObject({ message: "Réglages enregistrés." });
    as(admin.headers);
    const back = await expense(homeB, "450", "Joints");
    expect((await fin.validateExpenseAction(back.id!)).message).toContain("passée au journal");
  });

  it("the other organization keeps its own rule: no default there, nothing waits", async () => {
    as(otherAdmin.headers);
    const e = await expense(otherHome, "5000", "Toiture");
    expect((await fin.validateExpenseAction(e.id!)).message).toContain("passée au journal");
    // And it can't validate this organization's expenses.
    as(admin.headers);
    const mine = await expense(homeB, "100", "Clés");
    as(otherAdmin.headers);
    expect(await fin.validateExpenseAction(mine.id!)).toEqual({ error: expect.any(String) });
    expect((await db.expense.findUniqueOrThrow({ where: { id: mine.id! } })).status).toBe("DRAFT");
  });
});
