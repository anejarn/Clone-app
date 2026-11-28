import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * Lot 13, the AI layer, through the real server actions with the mock provider (never the real API): off unless
 * configured and turned on, the notice, role checks, isolation between organizations, the quota, the journal and its
 * costs, and the redaction of what leaves (checked on the mock's received payload). Two organizations created here;
 * their rows are removed at the end.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const settingsActions = await import("@/app/admin/parametres/ia/actions");
const listingActions = await import("@/app/admin/biens/ai-actions");
const reviewActions = await import("@/app/admin/avis/actions");
const messagingActions = await import("@/app/admin/messagerie/actions");
const { db } = await import("@/lib/server/db");
const { setAiProvider } = await import("@/lib/ai");
const { MockAiProvider } = await import("@/lib/ai/mock");
const { setNotifier } = await import("@/lib/notifications");
const { appendMessage, bookingConversation } = await import("@/lib/messaging/store");
const { runDailySummaries, todaySummary } = await import("@/lib/server/ai/summary");
const { aiUsageOverview } = await import("@/lib/server/ai/usage");
const { DAILY_JOBS } = await import("@/lib/server/jobs/worker");
const { encryptSecret } = await import("@/lib/secrets/access-codes");
const { staffToday } = await import("@/lib/server/admin/bookings");
const { signedInMember } = await import("./staff");

const TAG = `AI${Date.now()}`;
const DENIED = /Connectez-vous|Accès refusé|double authentification/;
const GUEST = { name: "Hannah Schmidt", email: `hannah-${TAG}@example.de`, phone: "+49 151 23456789" };
const ADDRESS = `27 Derb Lalla Azzouna ${TAG}`;
const DOOR_CODE = "8451";
const WIFI = "Zellige#2027";

let org: string;
let otherOrg: string;
let admin: Headers;
let otherAdmin: Headers;
let home: string;
let otherHome: string;
let ownerName: string;
let booking: string;
let message: string;
let review: string;
let mock: InstanceType<typeof MockAiProvider>;
const refused = new Map<string, Headers>();
const sent: { kind: string; to: unknown; text: string }[] = [];

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string | string[]> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}
const member = async (role: Role, organizationId: string | null, twoFactor = true) => (await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` })).headers;
const ALL_ON = { noticeAccepted: "on", listingText: "on", messageTranslation: "on", reviewReply: "on", dailySummary: "on", dailySummaryEmail: "on", messageToTask: "on", monthlyRequestQuota: "100", monthlyTokenQuota: "1000000", model: "" };
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function makeHome(organizationId: string, title: string) {
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  ownerName = `Karim Bennani${TAG.slice(-4)}`;
  const owner = await db.user.create({ data: { name: ownerName, email: `owner-${TAG}-${Math.random().toString(36).slice(2, 7)}@test.sigma.test`, role: "OWNER", organizationId } });
  const l = await db.listing.create({
    data: {
      title,
      // A text the team typed carelessly: the owner's name, the address and the door code must not leave.
      description: `Riad calme avec patio. Propriétaire ${ownerName}, ${ADDRESS}, code de la porte ${DOOR_CODE}.`,
      organizationId,
      placeId: place.id,
      ownerId: owner.id,
      address: ADDRESS,
      lat: 31.63,
      lng: -7.99,
      maxGuests: 4,
      bedrooms: 2,
      beds: 2,
      priceCents: 120_000,
      cleaningFeeCents: 0,
      commissionBps: 2000,
    },
  });
  await db.guideAccessCode.create({ data: { organizationId, listingId: l.id, kind: "DOOR", valueEnc: encryptSecret(DOOR_CODE, { organizationId, listingId: l.id, purpose: "access-code" }) } });
  await db.listingGuide.create({ data: { organizationId, listingId: l.id, wifiName: "Riad", wifiPasswordEnc: encryptSecret(WIFI, { organizationId, listingId: l.id, purpose: "wifi" }) } });
  return l.id;
}

beforeAll(async () => {
  org = (await db.organization.create({ data: { name: `IA ${TAG}`, slug: `ai-${TAG.toLowerCase()}` } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre IA ${TAG}`, slug: `ai-other-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", org);
  otherAdmin = await member("ADMIN", otherOrg);
  refused.set("agent", await member("AGENT", org));
  refused.set("owner", await member("OWNER", org, false));
  refused.set("admin without 2FA", await member("ADMIN", org, false));
  home = await makeHome(org, `Riad Zellige ${TAG}`);
  otherHome = await makeHome(otherOrg, `Riad Autre ${TAG}`);
  const today = staffToday();
  const iso = today.toISOString().slice(0, 10);
  booking = (
    await db.booking.create({
      data: { organizationId: org, listingId: home, source: "BOOKING", externalRef: `${Date.now()}`.slice(-10), guestName: GUEST.name, guestEmail: GUEST.email, guestPhone: GUEST.phone, checkIn: asDate(iso), checkOut: new Date(asDate(iso).getTime() + 3 * 86_400_000), adults: 2, nightlyCents: 120_000, cleaningFeeCents: 0, serviceFeeCents: 0, totalCents: 360_000 },
    })
  ).id;
  message = await db.$transaction(async (tx) => {
    const c = await bookingConversation(tx, org, booking);
    return (
      await appendMessage(tx, {
        organizationId: org,
        conversationId: c.id,
        direction: "IN",
        channel: "WHATSAPP",
        language: "de",
        text: `Hallo, hier ist Hannah Schmidt (${GUEST.email}, ${GUEST.phone}). Die Klimaanlage funktioniert nicht, la clim ne marche pas ! Der Code ${DOOR_CODE} geht, WLAN-Passwort ${WIFI} auch.`,
      })
    ).id;
  });
  review = (await db.review.create({ data: { organizationId: org, listingId: home, source: "GUIDE", bookingId: booking, rating: 3, body: `Schöner Riad, aber laut. Grüße, Hannah Schmidt`, locale: "de", reviewerName: "Hannah" } })).id;
  setNotifier({ name: "test", channels: ["email"], send: async (n) => (sent.push({ kind: n.kind, to: n.to, text: n.text }), { delivered: true, channel: "email" }) });
});

beforeEach(() => as(admin));

afterAll(async () => {
  setAiProvider(undefined);
  setNotifier(undefined);
  const orgs = { organizationId: { in: [org, otherOrg] } };
  await db.$transaction([
    db.aiDailySummary.deleteMany({ where: orgs }),
    db.aiListingDraft.deleteMany({ where: orgs }),
    db.aiUsage.deleteMany({ where: orgs }),
    db.aiSettings.deleteMany({ where: orgs }),
    db.ticket.deleteMany({ where: orgs }),
    db.review.deleteMany({ where: orgs }),
    db.conversation.deleteMany({ where: orgs }),
    db.booking.deleteMany({ where: orgs }),
    db.guideAccessCode.deleteMany({ where: orgs }),
    db.listingGuide.deleteMany({ where: orgs }),
    db.listing.deleteMany({ where: orgs }),
  ]);
});

describe("off unless configured and turned on", () => {
  it("without a provider key, everything says « IA non configurée » and nothing is journaled", async () => {
    setAiProvider(undefined); // the test environment has no DEEPSEEK_API_KEY
    expect((await settingsActions.saveAiSettingsAction({}, form(ALL_ON))).message).toMatch(/enregistrés/);
    expect((await listingActions.draftListingTextsAction(home, {}, form({ mode: "translate", locale: "en" }))).error).toMatch(/IA non configurée/);
    expect((await reviewActions.draftReviewReplyAction(review)).error).toMatch(/IA non configurée/);
    expect((await messagingActions.suggestTicketAction(message)).error).toMatch(/IA non configurée/);
    // Translation falls back to the typed one.
    expect((await messagingActions.translateAction(message, {}, form({ language: "fr", intent: "auto" }))).error).toMatch(/Aucun service de traduction/);
    expect(await db.aiUsage.count({ where: { organizationId: org } })).toBe(0);
  });

  it("a feature can't be turned on without the notice, and an organization without settings is off", async () => {
    mock = new MockAiProvider();
    setAiProvider(mock);
    expect((await settingsActions.saveAiSettingsAction({}, form({ ...ALL_ON, noticeAccepted: "" }))).error).toMatch(/notice/);
    as(otherAdmin);
    expect((await listingActions.draftListingTextsAction(otherHome, {}, form({ mode: "translate", locale: "en" }))).error).toMatch(/notice/);
    expect(mock.requests).toHaveLength(0);
  });

  it("only an associé with double authentification changes the settings or uses the AI", async () => {
    for (const [who, h] of refused) {
      as(h);
      expect((await settingsActions.saveAiSettingsAction({}, form(ALL_ON))).error, who).toMatch(DENIED);
      expect((await settingsActions.regenerateSummaryAction({})).error, who).toMatch(DENIED);
      expect((await listingActions.draftListingTextsAction(home, {}, form({ mode: "translate", locale: "en" }))).error, who).toMatch(DENIED);
      expect((await reviewActions.draftReviewReplyAction(review)).error, who).toMatch(DENIED);
      expect((await messagingActions.suggestTicketAction(message)).error, who).toMatch(DENIED);
    }
    expect(mock.requests).toHaveLength(0);
  });
});

describe("the features, with the mock provider", () => {
  it("listing texts: drafts in several languages, accepted (French changes the fiche) or rejected; nothing private sent", async () => {
    expect((await settingsActions.saveAiSettingsAction({}, form(ALL_ON))).message).toMatch(/enregistrés/);
    const r = await listingActions.draftListingTextsAction(home, {}, form({ mode: "translate", locale: ["fr", "en", "zh", "ar"], instructions: `Mettre en avant le patio, appeler ${GUEST.phone}` }));
    expect(r.message).toMatch(/4 brouillons/);
    const sentText = mock.sentText();
    for (const secret of [ADDRESS, "Lalla Azzouna", ownerName, DOOR_CODE, GUEST.phone, "151 23456789"]) expect(sentText, secret).not.toContain(secret);
    expect(sentText).toContain("[ADRESSE_1]");
    const drafts = await db.aiListingDraft.findMany({ where: { listingId: home }, orderBy: { locale: "asc" } });
    expect(drafts.map((d) => d.locale)).toEqual(["ar", "en", "fr", "zh"]);
    // A draft still holding a placeholder can't be accepted as it is.
    const fr = drafts.find((d) => d.locale === "fr")!;
    expect((await listingActions.acceptListingDraftAction(fr.id, {}, form({ title: fr.title, description: "Au [ADRESSE_1]" }))).error).toMatch(/marqueur/);
    expect((await listingActions.acceptListingDraftAction(fr.id, {}, form({ title: "Riad Zellige, patio et calme", description: "Un riad calme." }))).message).toMatch(/fiche est mise à jour/);
    expect(await db.listing.findUniqueOrThrow({ where: { id: home }, select: { title: true } })).toEqual({ title: "Riad Zellige, patio et calme" });
    const en = drafts.find((d) => d.locale === "en")!;
    // Another organization's associé: « introuvable ».
    as(otherAdmin);
    expect((await listingActions.acceptListingDraftAction(en.id, {}, form({ title: "Hacked title", description: "x" }))).error).toMatch(/introuvable/);
    expect((await listingActions.rejectListingDraftAction(en.id, {})).error).toMatch(/introuvable/);
    expect((await listingActions.draftListingTextsAction(home, {}, form({ mode: "translate", locale: "en" }))).error).toMatch(/introuvable|notice/);
    as(admin);
    expect((await listingActions.acceptListingDraftAction(en.id, {}, form({ title: en.title, description: en.description }))).message).toMatch(/accepté/);
    expect((await listingActions.rejectListingDraftAction(drafts.find((d) => d.locale === "zh")!.id, {})).message).toMatch(/rejeté/);
    const audit = await db.auditLog.findMany({ where: { organizationId: org, action: { startsWith: "ai." } }, select: { action: true } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["ai.settings_updated", "ai.listing_draft_created", "ai.listing_draft_accepted", "ai.listing_draft_rejected"]));
  });

  it("translation of a message: redacted payload, values restored in the stored translation", async () => {
    mock.requests.length = 0;
    const r = await messagingActions.translateAction(message, {}, form({ language: "fr", intent: "auto" }));
    expect(r.message).toMatch(/Traduction ajoutée/);
    const out = mock.sentText();
    for (const secret of ["Hannah", "Schmidt", GUEST.email, GUEST.phone, "23456789", DOOR_CODE, WIFI]) expect(out, secret).not.toContain(secret);
    expect(out).toMatch(/\[NOM_1\][\s\S]*\[EMAIL_1\][\s\S]*\[TEL_1\]/);
    // The mock echoes: the translation has the guest's values back, for the team.
    expect(r.translation).toContain(GUEST.phone);
    expect(r.translation).toContain(WIFI);
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: org, action: "message.translation_set", targetId: message }, orderBy: { createdAt: "desc" } });
    expect(audit.details).toMatchObject({ by: "ai:mock" });
  });

  it("review reply draft in the review's language, without the guest's identity; returned, not saved", async () => {
    mock.requests.length = 0;
    const r = await reviewActions.draftReviewReplyAction(review);
    expect(r.reply).toMatch(/Simulation/);
    expect(mock.requests[0].messages[0].content).toContain("German");
    expect(mock.sentText()).not.toMatch(/Hannah|Schmidt/);
    expect((await db.review.findUniqueOrThrow({ where: { id: review } })).reply).toBeNull();
    as(otherAdmin);
    expect((await reviewActions.draftReviewReplyAction(review)).error).toMatch(/introuvable|notice/);
  });

  it("message → ticket: a suggestion, then one click creates it (never automatic)", async () => {
    const tickets = await db.ticket.count({ where: { organizationId: org } });
    const s = await messagingActions.suggestTicketAction(message);
    expect(s.suggestion).toMatchObject({ problem: true, category: "AIR_CONDITIONING", listingId: home });
    expect(await db.ticket.count({ where: { organizationId: org } })).toBe(tickets);
    const created = await messagingActions.createTicketFromMessageAction(message, {}, form({ listingId: home, title: s.suggestion!.title, description: "Vérifier la clim", category: "AIR_CONDITIONING", priority: "HIGH" }));
    expect(created.message).toMatch(/Panne créée/);
    expect(await db.ticket.count({ where: { organizationId: org, category: "AIR_CONDITIONING" } })).toBe(1);
    as(otherAdmin);
    expect((await messagingActions.createTicketFromMessageAction(message, {}, form({ listingId: otherHome, title: "x", category: "OTHER", priority: "LOW" }))).error).toMatch(/introuvable/);
  });

  it("daily summary by the worker: aggregated figures only, stored, e-mailed to the associés", async () => {
    expect(DAILY_JOBS.map((j) => j.name)).toContain("ai-daily-summary");
    mock.requests.length = 0;
    const r = await runDailySummaries();
    expect(r).toMatchObject({ written: 1, failed: 0 });
    const req = mock.requests.find((q) => q.kind === "DAILY_SUMMARY")!;
    const payload = req.messages.map((m) => m.content).join("\n");
    expect(payload).toContain('"arrivals":[{');
    for (const secret of ["Hannah", "Schmidt", GUEST.email, GUEST.phone, ADDRESS]) expect(payload, secret).not.toContain(secret);
    expect((await todaySummary(org))?.text).toMatch(/1 arrivée/);
    // Both associés of the organization (with and without double authentification).
    expect(sent.filter((n) => n.kind === "ai_daily_summary")).toHaveLength(2);
    expect((await settingsActions.regenerateSummaryAction({})).message).toMatch(/Résumé du jour/);
  });
});

describe("quota, journal and costs", () => {
  it("every request is journaled with tokens and cost, never a text", async () => {
    const rows = await db.aiUsage.findMany({ where: { organizationId: org } });
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.every((r) => r.status === "OK" && r.promptTokens > 0 && r.costMicroUsd > 0 && r.provider === "mock")).toBe(true);
    expect(rows.some((r) => r.redactions > 0)).toBe(true);
    const json = JSON.stringify(rows);
    for (const secret of ["Hannah", "Klimaanlage", "patio", DOOR_CODE]) expect(json).not.toContain(secret);
    const overview = await aiUsageOverview(org);
    expect(overview.month.requests).toBe(rows.length);
    expect(overview.month.costMicroUsd).toBe(rows.reduce((s, r) => s + r.costMicroUsd, 0));
  });

  it("over the monthly quota nothing is sent: refused and journaled", async () => {
    const used = await db.aiUsage.count({ where: { organizationId: org, status: { in: ["OK", "ERROR", "PENDING"] } } });
    expect((await settingsActions.saveAiSettingsAction({}, form({ ...ALL_ON, monthlyRequestQuota: String(used + 1) }))).message).toBeDefined();
    mock.requests.length = 0;
    expect((await reviewActions.draftReviewReplyAction(review)).reply).toBeDefined();
    expect((await reviewActions.draftReviewReplyAction(review)).error).toMatch(/Quota/);
    expect(mock.requests).toHaveLength(1);
    expect(await db.aiUsage.count({ where: { organizationId: org, status: "REFUSED" } })).toBe(1);
    // The token quota too.
    await settingsActions.saveAiSettingsAction({}, form({ ...ALL_ON, monthlyTokenQuota: "10" }));
    expect((await messagingActions.suggestTicketAction(message)).error).toMatch(/Quota/);
    expect(mock.requests).toHaveLength(1);
  });

  it("a provider failure is journaled as an error and says so", async () => {
    await settingsActions.saveAiSettingsAction({}, form(ALL_ON));
    const { AiError } = await import("@/lib/ai/types");
    mock.failWith = new AiError("TIMEOUT", "timeout", true);
    expect((await reviewActions.draftReviewReplyAction(review)).error).toMatch(/n'a pas répondu/);
    mock.failWith = null;
    expect(await db.aiUsage.findFirst({ where: { organizationId: org, status: "ERROR" }, select: { errorCode: true } })).toEqual({ errorCode: "TIMEOUT" });
  });

  it("isolation: the other organization's journal and quota are its own", async () => {
    const other = await aiUsageOverview(otherOrg);
    expect(other.month.requests).toBe(0);
    expect(other.recent).toHaveLength(0);
    as(otherAdmin);
    expect((await settingsActions.saveAiSettingsAction({}, form({ ...ALL_ON, monthlyRequestQuota: "5" }))).message).toBeDefined();
    expect((await listingActions.draftListingTextsAction(otherHome, {}, form({ mode: "write", locale: "es" }))).message).toMatch(/1 brouillon/);
    expect(await db.aiUsage.count({ where: { organizationId: otherOrg } })).toBe(1);
    expect((await db.aiSettings.findUniqueOrThrow({ where: { organizationId: org } })).monthlyRequestQuota).toBe(100);
  });
});
