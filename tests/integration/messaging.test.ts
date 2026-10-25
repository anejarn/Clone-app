import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * Messagerie (Lot 8) through the real server actions, routes and functions: received e-mails into the inbox (a
 * platform's guest-message notification threaded to its stay by the reservation code, a guest's own e-mail threaded
 * by address, attachments encrypted), idempotency on the providers' ids (e-mail Message-ID, WhatsApp message id), the
 * WhatsApp webhook (off without a provider), sending by hand (MANUAL → « Marquer envoyé ») and through a provider,
 * texts encrypted in the database and never in the audit trail, automatic messages (planned once per stay and trigger,
 * made once even by two workers at once, moved when the dates change, cancelled with the stay, a home's setting),
 * templates, and who may do what: anonymous visitors, guests, owners, agents and an associé without double
 * authentification are refused; another organization's associé finds nothing (« introuvable », 404).
 *
 * Rows: a home of its own in the Sigma organization (seeded templates), bookings from day 300, its own conversations;
 * another organization for the isolation checks. Everything is removed at the end; accounts go with
 * tests/integration/cleanup-accounts.ts.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const act = await import("@/app/admin/messagerie/actions");
const { GET: attachmentRoute } = await import("@/app/api/admin/messagerie/pieces/[id]/[index]/route");
const { GET: whatsappGet, POST: whatsappPost } = await import("@/app/api/messaging/whatsapp/route");
const { createStaffEntry, cancelStaffBooking, rescheduleStaffBooking } = await import("@/lib/server/admin/bookings");
const { parseEntryForm, parseRescheduleForm } = await import("@/lib/admin/booking-form");
const { ingestInboundEmail } = await import("@/lib/server/channels/email/process");
const { getConversation, listConversations } = await import("@/lib/server/messaging/inbox");
const { toSendList } = await import("@/lib/server/messaging/auto");
const { materializeAutoMessage } = await import("@/lib/messaging/auto");
const { syncBookingAutoMessages } = await import("@/lib/messaging/plan");
const { setWhatsappWebhookProvider } = await import("@/lib/channels/messaging/whatsapp");
const { setNotifier } = await import("@/lib/notifications");
const { setFileStorage } = await import("@/lib/storage");
const { LocalStorage } = await import("@/lib/storage/local");
const { localInstant } = await import("@/lib/operations/schedule");
const { db } = await import("@/lib/server/db");
const { day, sigmaOrgId } = await import("./helpers");
const { signedInMember } = await import("./staff");

type Authorized = import("@/lib/server/authz").Authorized;

const sigma = await sigmaOrgId();
const TAG = `M${Date.now()}`;
const RUN = TAG.slice(-6);
const CODE = `HM${"MSG" + RUN}`.slice(0, 10).toUpperCase();
const CODE2 = `HMW${RUN}9`.slice(0, 10).toUpperCase();
const TZ = "Africa/Casablanca";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const GUEST_EMAIL = `ana-${TAG.toLowerCase()}@example.test`;
const GUEST_PHONE = "+34 611 000 314";

interface Member {
  headers: Headers;
  actor: Authorized;
  id: string;
}

let storeDir: string;
let admin: Member;
let otherAdmin: Member;
let otherOrg: string;
let home: string;
let otherHome: string;
const refused = new Map<string, Headers>();
const ownListings: string[] = [];

const as = (h: Headers) => {
  ctx.headers = h;
};
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}

async function member(role: Role, organizationId: string | null, twoFactor = true): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  const actor: Authorized = { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId: organizationId ?? "" };
  return { headers: m.headers, actor, id: m.user.id };
}

async function makeHome(organizationId: string, title: string) {
  const owner = await db.user.create({ data: { name: `Owner ${TAG}`, email: `owner-${title.replace(/\W/g, "").toLowerCase()}-${TAG.toLowerCase()}@test.sigma.test`, role: "OWNER", organizationId } });
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const l = await db.listing.create({
    data: { title: `${title} ${TAG}`, description: "x", organizationId, placeId: place.id, ownerId: owner.id, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 90_000 },
  });
  ownListings.push(l.id);
  await db.listingGuide.create({ data: { listingId: l.id, organizationId, wifiName: `Wifi-${RUN}` } });
  return l.id;
}

async function direct(actor: Authorized, listingId: string, from: number, to: number, extra: Record<string, string> = {}) {
  const e = parseEntryForm("directe", { listingId, checkIn: day(from), checkOut: day(to), adults: "2", children: "0", note: "", guestName: "Ana Exemple", guestPhone: GUEST_PHONE, guestEmail: GUEST_EMAIL, channel: "WHATSAPP", nightly: "", cleaning: "", ...extra });
  if (!e.ok) throw new Error(JSON.stringify(e.fieldErrors));
  return (await createStaffEntry(actor, e.entry)).id;
}

async function platform(listingId: string, from: number, to: number, code: string) {
  const e = parseEntryForm("plateforme", { listingId, checkIn: day(from), checkOut: day(to), adults: "2", children: "0", source: "AIRBNB", externalRef: code, guestName: "Camille Testeur", guestPhone: "", guestEmail: "", total: "", cleaning: "", note: "" });
  if (!e.ok) throw new Error(JSON.stringify(e.fieldErrors));
  return (await createStaffEntry(admin.actor, e.entry)).id;
}

const airbnbMessage = (id: string, code: string, words: string) =>
  new TextEncoder().encode(`From: Airbnb <automated@airbnb.com>\r\nTo: x@sigma.test\r\nSubject: Nouveau message de Camille Testeur\r\nMessage-ID: <${id}@airbnb.test>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nCamille Testeur vous a envoyé un message au sujet de la réservation ${code} :\r\n\r\n« ${words} »\r\n\r\nRépondre dans l'application\r\n`);

const ingest = (raw: Uint8Array) => ingestInboundEmail({ organizationId: sigma, raw, via: "MANUAL", actorId: admin.id });

const autoOf = (bookingId: string) => db.autoMessage.findMany({ where: { bookingId }, orderBy: { trigger: "asc" } });
const canSendNothing = () => false;

beforeAll(async () => {
  storeDir = await mkdtemp(join(tmpdir(), "sigma-messaging-"));
  setFileStorage(new LocalStorage(storeDir));
  admin = await member("ADMIN", sigma);
  home = await makeHome(sigma, "Riad messagerie");
  otherOrg = (await db.organization.create({ data: { name: "Autre conciergerie", slug: `msg-${TAG.toLowerCase()}` } })).id;
  otherAdmin = await member("ADMIN", otherOrg);
  otherHome = await makeHome(otherOrg, "Dar autre");
  refused.set("anonymous", new Headers());
  refused.set("guest", (await member("GUEST", null, false)).headers);
  refused.set("owner", (await member("OWNER", sigma, false)).headers);
  refused.set("agent", (await member("AGENT", sigma)).headers);
  refused.set("admin without 2FA", (await member("ADMIN", sigma, false)).headers);
});

beforeEach(() => {
  as(admin.headers);
  setNotifier(undefined);
  setWhatsappWebhookProvider(undefined);
});

afterAll(async () => {
  const bookingIds = (await db.booking.findMany({ where: { listingId: { in: ownListings } }, select: { id: true } })).map((b) => b.id);
  const emails = (await db.inboundEmail.findMany({ where: { organizationId: sigma, createdById: admin.id }, select: { id: true } })).map((e) => e.id);
  const convIds = (await db.conversation.findMany({ where: { OR: [{ messages: { some: { inboundEmailId: { in: emails } } } }, { organizationId: otherOrg }, { listingId: { in: ownListings } }, { bookingId: { in: bookingIds } }, { platformRef: { in: [CODE, CODE2] } }, { messages: { some: { externalId: { contains: RUN } } } }] }, select: { id: true } })).map((c) => c.id);
  const messageIds = (await db.message.findMany({ where: { conversationId: { in: convIds } }, select: { id: true } })).map((m) => m.id);
  await db.auditLog.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { targetId: { in: [...ownListings, ...bookingIds, ...convIds, ...messageIds] } }] } });
  await db.conversation.deleteMany({ where: { id: { in: convIds } } });
  await db.messageTemplate.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { name: { contains: TAG } }] } });
  await db.$transaction([
    db.$queryRaw`SELECT set_config('sigma.ledger_reset', 'on', true)`,
    db.financialEntry.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { bookingId: { in: bookingIds } }] } }),
    db.booking.deleteMany({ where: { listingId: { in: ownListings } } }),
  ]);
  await db.inboundEmail.deleteMany({ where: { organizationId: sigma, createdById: admin.id } });
  await db.listing.deleteMany({ where: { id: { in: ownListings } } });
  await db.user.deleteMany({ where: { organizationId: otherOrg } });
  await db.organization.delete({ where: { id: otherOrg } });
  setFileStorage(undefined);
  setNotifier(undefined);
  setWhatsappWebhookProvider(undefined);
  await rm(storeDir, { recursive: true, force: true });
});

describe("the inbox from received e-mails", () => {
  it("a platform's guest message is threaded to its stay by the reservation code; the same e-mail again adds nothing", async () => {
    const bookingId = await platform(home, 300, 303, CODE);
    const r1 = await ingest(airbnbMessage(`m1-${RUN}`, CODE, "Pouvons-nous arriver vers 13 h ?"));
    expect(r1).toMatchObject({ status: "PROCESSED", outcome: "INBOX", bookingId, duplicate: false });
    const r2 = await ingest(airbnbMessage(`m2-${RUN}`, CODE, "Et y a-t-il un parking ?"));
    expect(r2).toMatchObject({ status: "PROCESSED", outcome: "INBOX", bookingId });
    // Received again (same Message-ID): the first outcome, no new message.
    expect(await ingest(airbnbMessage(`m1-${RUN}`, CODE, "Pouvons-nous arriver vers 13 h ?"))).toMatchObject({ duplicate: true });

    const conv = await db.conversation.findFirstOrThrow({ where: { bookingId } });
    const c = (await getConversation(admin.actor, conv.id))!;
    expect(c.messages.map((m) => [m.direction, m.channel, m.text])).toEqual([
      ["IN", "AIRBNB", "Pouvons-nous arriver vers 13 h ?"],
      ["IN", "AIRBNB", "Et y a-t-il un parking ?"],
    ]);
    expect(c).toMatchObject({ unreadCount: 2, status: "OPEN", channels: ["AIRBNB"], replyChannel: "AIRBNB", guest: { name: "Camille Testeur" }, booking: { id: bookingId, externalRef: CODE } });
    expect(c.messages[0].language).toBe("fr");
    // Platform messages can only be answered in the platform's app (no official API before V3-8).
    expect(c.capabilities.find((x) => x.channel === "AIRBNB")).toMatchObject({ canSend: false, manual: "copy", status: expect.stringMatching(/API officielle requise \(V3-8\)/) });

    // Encrypted at rest: neither the text nor the guest's name in clear; nothing of them in the audit trail.
    const raw = await db.$queryRaw<{ bodyEnc: string }[]>`SELECT "bodyEnc" FROM "messages" WHERE "conversationId" = ${conv.id}`;
    for (const r of raw) expect(r.bodyEnc).toMatch(/^v1\./);
    expect(JSON.stringify(raw)).not.toContain("parking");
    expect((await db.conversation.findUniqueOrThrow({ where: { id: conv.id } })).guestEnc).toMatch(/^v1\./);
    const audit = await db.auditLog.findMany({ where: { OR: [{ targetId: conv.id }, { targetId: { in: c.messages.map((m) => m.id) } }] } });
    expect(audit.map((a) => a.action)).toContain("message.received");
    expect(JSON.stringify(audit)).not.toMatch(/parking|13 h|Camille/);
    await expect(db.$executeRaw`UPDATE "messages" SET "bodyEnc" = 'en clair' WHERE "conversationId" = ${conv.id}`).rejects.toThrow(/messages_body_check/);
  });

  it("a message for a code Sigma doesn't have yet waits in a conversation of that code, linked once the stay exists", async () => {
    const r = await ingest(airbnbMessage(`w1-${RUN}`, CODE2, "Hello, is the riad quiet?"));
    expect(r).toMatchObject({ outcome: "INBOX", bookingId: null });
    const waiting = await db.conversation.findFirstOrThrow({ where: { organizationId: sigma, platformRef: CODE2 } });
    expect(waiting.bookingId).toBeNull();
    const bookingId = await platform(home, 310, 312, CODE2);
    expect(await ingest(airbnbMessage(`w2-${RUN}`, CODE2, "Thanks!"))).toMatchObject({ bookingId });
    expect(await db.conversation.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({ bookingId, listingId: home });
    expect(await db.message.count({ where: { conversationId: waiting.id } })).toBe(2);
  });

  it("a guest's own e-mail goes to their stay (by address), with its attachment encrypted and served to the associés only", async () => {
    const bookingId = await direct(admin.actor, home, 320, 323);
    const boundary = "b-" + RUN;
    const raw = new TextEncoder().encode(
      `From: Ana Exemple <${GUEST_EMAIL}>\r\nSubject: Parking\r\nMessage-ID: <direct-${RUN}@example.test>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nBonjour, est-ce que nous pouvons garer la voiture ? Merci\r\n--${boundary}\r\nContent-Type: image/png; name="plan.png"\r\nContent-Disposition: attachment; filename="plan.png"\r\nContent-Transfer-Encoding: base64\r\n\r\n${PNG.toString("base64")}\r\n--${boundary}--\r\n`,
    );
    expect(await ingest(raw)).toMatchObject({ outcome: "INBOX", bookingId });
    const conv = await db.conversation.findFirstOrThrow({ where: { bookingId } });
    const m = await db.message.findFirstOrThrow({ where: { conversationId: conv.id, channel: "EMAIL" } });
    const att = m.attachments as { key: string; name: string }[];
    expect(att).toHaveLength(1);
    // The stored file is an envelope, not the image.
    const { fileStorage } = await import("@/lib/storage");
    expect(Buffer.from((await fileStorage().get(att[0].key))!.bytes).subarray(0, 4).toString()).toBe("SGE1");
    const url = `http://localhost:3100/api/admin/messagerie/pieces/${m.id}/0`;
    const params = { params: Promise.resolve({ id: m.id, index: "0" }) };
    const ok = await attachmentRoute(new Request(url, { headers: admin.headers }), params);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await ok.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await attachmentRoute(new Request(url, { headers: otherAdmin.headers }), params)).status).toBe(404);
    for (const [who, h] of refused) expect((await attachmentRoute(new Request(url, { headers: h }), params)).status, who).toBeGreaterThanOrEqual(401);

    // A stranger's e-mail: their own conversation; an automatic mailing: ignored.
    const stranger = new TextEncoder().encode(`From: Zoe <zoe-${RUN}@example.test>\r\nSubject: Disponible en mai ?\r\nMessage-ID: <stranger-${RUN}@example.test>\r\n\r\nAvez-vous un riad libre en mai ?`);
    expect(await ingest(stranger)).toMatchObject({ outcome: "INBOX", bookingId: null });
    expect(await ingest(new TextEncoder().encode(`From: news@x.test\r\nList-Unsubscribe: <https://x.test/u>\r\nSubject: News ${RUN}\r\nMessage-ID: <news-${RUN}@x.test>\r\n\r\nPromo`))).toMatchObject({ status: "IGNORED" });
  });
});

describe("WhatsApp webhook", () => {
  it("is off without a provider; with one, threads by phone and adds a message delivered twice once", async () => {
    const req = (body: string, method = "POST") => new Request("http://localhost:3100/api/messaging/whatsapp?hub.challenge=42", { method, ...(method === "POST" && { body }) });
    expect((await whatsappPost(req("{}"))).status).toBe(404);
    expect((await whatsappGet(req("", "GET"))).status).toBe(404);
    const bookingId = await direct(admin.actor, home, 330, 332);
    setWhatsappWebhookProvider({
      name: "fake",
      verify: (u) => u.searchParams.get("hub.challenge"),
      authenticate: async (h) => h.get("x-signature") === "ok",
      parse: async (body) => {
        const j = JSON.parse(new TextDecoder().decode(body)) as { id: string; text: string };
        return [{ organizationId: sigma, messages: [{ channel: "WHATSAPP", externalId: j.id, from: { name: "Ana", phone: "0034611000314", email: null }, text: j.text, receivedAt: new Date() }] }];
      },
    });
    expect(await (await whatsappGet(req("", "GET"))).text()).toBe("42");
    expect((await whatsappPost(req(JSON.stringify({ id: `wa-${RUN}`, text: "Hola" })))).status).toBe(401);
    const signed = (body: string) => new Request("http://localhost:3100/api/messaging/whatsapp", { method: "POST", body, headers: { "x-signature": "ok" } });
    expect(await (await whatsappPost(signed(JSON.stringify({ id: `wa-${RUN}`, text: "Hola, llegamos a las 14h" })))).json()).toEqual({ received: 1, duplicates: 0, failed: 0 });
    expect(await (await whatsappPost(signed(JSON.stringify({ id: `wa-${RUN}`, text: "Hola, llegamos a las 14h" })))).json()).toEqual({ received: 0, duplicates: 1, failed: 0 });
    // Threaded to the guest's stay closest to today with that phone (one of this file's stays).
    const msg = await db.message.findFirstOrThrow({ where: { organizationId: sigma, channel: "WHATSAPP", externalId: `wa-${RUN}` }, select: { conversation: { select: { bookingId: true, listingId: true } } } });
    expect(msg.conversation.listingId).toBe(home);
    expect(msg.conversation.bookingId).not.toBeNull();
    expect(await db.booking.count({ where: { id: bookingId } })).toBe(1);
  });
});

describe("senders' keys", () => {
  it("a conversation keyed by the first version's salted SHA-256 still gets the sender's next message, then carries the HMAC key", async () => {
    const { ingestInboundMessages } = await import("@/lib/server/messaging/inbound");
    const { guestKey } = await import("@/lib/secrets/messaging");
    const legacy = `phone:${createHash("sha256").update(`sigma:conversation:phone:org=${otherOrg}:`).update("212655443322").digest("hex")}`;
    const old = await db.conversation.create({ data: { organizationId: otherOrg, guestKey: legacy }, select: { id: true } });
    const wa = (id: string, phone: string) => ({ channel: "WHATSAPP" as const, externalId: `${id}-${RUN}`, from: { name: "Youssef", phone, email: null }, text: "Salam", receivedAt: new Date() });
    expect(await ingestInboundMessages(otherOrg, [wa("legacy-1", "06 55 44 33 22")])).toEqual({ received: 1, duplicates: 0, failed: 0 });
    const conv = await db.conversation.findUniqueOrThrow({ where: { id: old.id }, select: { guestKey: true, _count: { select: { messages: true } } } });
    expect(conv).toEqual({ guestKey: guestKey("phone", "+212655443322", otherOrg), _count: { messages: 1 } });
    // The same number typed the international way lands there too; never in another organization's conversation.
    expect(await ingestInboundMessages(otherOrg, [wa("legacy-2", "00212 655 443 322")])).toEqual({ received: 1, duplicates: 0, failed: 0 });
    expect(await db.message.count({ where: { conversationId: old.id } })).toBe(2);
    expect(await db.conversation.count({ where: { organizationId: otherOrg, guestKey: { not: null }, bookingId: null } })).toBe(1);
    expect(guestKey("phone", "+212655443322", sigma)).not.toBe(conv.guestKey);
    await db.message.deleteMany({ where: { conversationId: old.id } });
    await db.conversation.delete({ where: { id: old.id } });
  });
});

describe("sending", () => {
  it("without a provider « Envoyer » waits « À envoyer » with its wa.me link, until « Marquer envoyé »; with one it is sent", async () => {
    const bookingId = await direct(admin.actor, home, 340, 342);
    const convId = await db.$transaction(async (tx) => (await (await import("@/lib/messaging/store")).bookingConversation(tx, sigma, bookingId)).id);
    const sent = await act.sendReplyAction(convId, {}, form({ channel: "WHATSAPP", text: "Bonjour Ana, à bientôt !" }));
    expect(sent).toMatchObject({ delivered: false, sentId: expect.any(String) });
    const list = await toSendList(admin.actor);
    const item = list.waiting.find((w) => w.id === sent.sentId)!;
    expect(item).toMatchObject({ channel: "WHATSAPP", deliveryStatus: "MANUAL", links: { route: "whatsapp", whatsapp: "https://wa.me/34611000314?text=Bonjour%20Ana%2C%20%C3%A0%20bient%C3%B4t%20!" } });
    expect(await act.markSentAction(sent.sentId!, "whatsapp")).toEqual({ message: "Message marqué comme envoyé." });
    expect(await db.message.findUniqueOrThrow({ where: { id: sent.sentId } })).toMatchObject({ deliveryStatus: "SENT", sentVia: "manual:whatsapp", sentById: admin.id });
    // Again: nothing changes.
    expect((await act.markSentAction(sent.sentId!, "copy")).message).toBeDefined();
    expect((await db.message.findUniqueOrThrow({ where: { id: sent.sentId } })).sentVia).toBe("manual:whatsapp");

    // An e-mail provider plugged in lib/notifications: sent at once.
    const out: string[] = [];
    setNotifier({ name: "fake-mail", channels: ["email"], send: async (n) => (out.push(n.to.email ?? ""), { delivered: true, channel: "email" }) });
    const mail = await act.sendReplyAction(convId, {}, form({ channel: "EMAIL", subject: "Votre séjour", text: "Bonjour" }));
    expect(mail).toMatchObject({ delivered: true });
    expect(out).toEqual([GUEST_EMAIL]);
    expect(await db.message.findUniqueOrThrow({ where: { id: mail.sentId } })).toMatchObject({ deliveryStatus: "SENT", sentVia: "fake-mail" });

    // Notes are never sent; statuses and assignment.
    expect(await act.addNoteAction(convId, {}, form({ note: "Client fidèle" }))).toEqual({ message: "Note interne ajoutée." });
    expect(await db.message.count({ where: { conversationId: convId, channel: "NOTE", deliveryStatus: null } })).toBe(1);
    expect(await act.setConversationStatusAction(convId, "CLOSED")).toEqual({ message: "Conversation fermée." });
    expect(await act.assignConversationAction(convId, {}, form({ assigneeId: admin.id }))).toEqual({ message: "Conversation attribuée." });
    expect((await act.assignConversationAction(convId, {}, form({ assigneeId: otherAdmin.id }))).error).toMatch(/associé actif/);
    expect(await act.translateAction(sent.sentId!, {}, form({ language: "es", translation: "Hola Ana", intent: "manual" }))).toEqual({ message: "Traduction enregistrée." });
    expect((await act.translateAction(sent.sentId!, {}, form({ language: "es", intent: "auto" }))).error).toMatch(/Aucun service de traduction/);
    const c = (await getConversation(admin.actor, convId))!;
    expect(c).toMatchObject({ status: "CLOSED", assignee: { id: admin.id } });
    expect(c.messages.find((m) => m.id === sent.sentId)).toMatchObject({ translation: "Hola Ana", translationLanguage: "es" });
    expect((await listConversations(admin.actor, { status: "CLOSED", listingId: home })).items.some((x) => x.id === convId)).toBe(true);
    const audit = await db.auditLog.findMany({ where: { targetId: { in: c.messages.map((m) => m.id) } } });
    expect(JSON.stringify(audit)).not.toMatch(/Bonjour|Hola|fidèle/);
  });
});

describe("automatic messages", () => {
  it("planned once per stay and trigger, in the guest's language, made once even by two workers, moved with the dates, cancelled with the stay", async () => {
    const bookingId = await direct(admin.actor, home, 350, 355);
    await db.booking.update({ where: { id: bookingId }, data: { guestLocale: "es" } });
    let rows = await autoOf(bookingId);
    expect(rows.map((r) => [r.trigger, r.status]).sort()).toEqual(
      [["AFTER_DEPARTURE_1D", "SCHEDULED"], ["ARRIVAL_DAY", "SCHEDULED"], ["BEFORE_ARRIVAL_1D", "SCHEDULED"], ["BEFORE_ARRIVAL_3D", "SCHEDULED"], ["BOOKING_CONFIRMED", "SCHEDULED"], ["DEPARTURE_DAY", "SCHEDULED"], ["MID_STAY", "SCHEDULED"]].sort(),
    );
    const j1 = rows.find((r) => r.trigger === "BEFORE_ARRIVAL_1D")!;
    expect(j1.scheduledAt.toISOString()).toBe(localInstant(utc(day(349)), 600, TZ).toISOString());
    // Planning again changes nothing.
    await db.$transaction((tx) => syncBookingAutoMessages(tx, bookingId));
    expect((await autoOf(bookingId)).map((r) => r.updatedAt.getTime())).toEqual(rows.map((r) => r.updatedAt.getTime()));

    // Two workers at J-1 time: one message.
    const now = new Date(j1.scheduledAt.getTime() + 60_000);
    const results = await Promise.allSettled([0, 1].map(() => db.$transaction((tx) => materializeAutoMessage(tx, j1.id, { now, canSend: canSendNothing }))));
    expect(results.filter((r) => r.status === "fulfilled" && r.value.kind === "CREATED")).toHaveLength(1);
    const made = await db.autoMessage.findUniqueOrThrow({ where: { id: j1.id }, include: { message: true } });
    expect(made).toMatchObject({ status: "CREATED", missing: [] });
    expect(made.message).toMatchObject({ channel: "WHATSAPP", direction: "OUT", deliveryStatus: "MANUAL", language: "es", externalId: `auto:${j1.id}` });
    const c = (await getConversation(admin.actor, made.message!.conversationId))!;
    const text = c.messages.find((m) => m.id === made.messageId)!.text;
    expect(text).toContain("Hola Ana:");
    expect(text).toContain(`Riad messagerie ${TAG}`);
    expect(text).toMatch(/http:\/\/localhost:3100\/guide\/[A-Za-z0-9_-]{43}\?lang=es/);
    expect(text).not.toMatch(/\{|\}/);
    // A guide link was issued for the stay, automatically (audited, no token in the trail).
    expect(await db.guideLink.count({ where: { bookingId } })).toBe(1);

    // New dates: the J-1 waiting to be sent by hand is withdrawn and planned again; the others move.
    const r = parseRescheduleForm({ checkIn: day(360), checkOut: day(363), allowShortStay: "" });
    if (!r.ok) throw new Error(JSON.stringify(r.fieldErrors));
    await rescheduleStaffBooking(admin.actor, bookingId, r.input);
    rows = await autoOf(bookingId);
    const j1b = rows.find((x) => x.trigger === "BEFORE_ARRIVAL_1D")!;
    expect(j1b).toMatchObject({ status: "SCHEDULED", messageId: null });
    expect(j1b.scheduledAt.toISOString()).toBe(localInstant(utc(day(359)), 600, TZ).toISOString());
    expect(await db.message.count({ where: { id: made.messageId! } })).toBe(0);
    // 3 nights now: no mid-stay message.
    expect(rows.find((x) => x.trigger === "MID_STAY")).toMatchObject({ status: "SKIPPED", skippedReason: "SHORT_STAY" });

    // « Préparer maintenant », then cancel: what was still to send is cancelled, the unsent message withdrawn.
    expect(await act.prepareAutoMessageAction(j1b.id)).toEqual({ message: "Message préparé : il est dans « À envoyer »." });
    expect((await toSendList(admin.actor)).waiting.some((w) => w.auto?.trigger === "BEFORE_ARRIVAL_1D" && w.booking?.id === bookingId)).toBe(true);
    await cancelStaffBooking(admin.actor, bookingId);
    rows = await autoOf(bookingId);
    expect(rows.filter((x) => x.status === "SCHEDULED")).toEqual([]);
    expect(rows.find((x) => x.trigger === "BEFORE_ARRIVAL_1D")).toMatchObject({ status: "CANCELLED", messageId: null });
    expect(await db.message.count({ where: { externalId: `auto:${j1b.id}` } })).toBe(0);
  });

  it("a home's setting turns its messages off; « Ne pas envoyer » drops one", async () => {
    const bookingId = await direct(admin.actor, home, 370, 372);
    expect(await act.setListingAutoMessagesAction(home, {}, form({ enabled: "on", on_BOOKING_CONFIRMED: "on", on_BEFORE_ARRIVAL_1D: "on" }))).toEqual({ message: "Réglage du bien enregistré." });
    await db.$transaction((tx) => syncBookingAutoMessages(tx, bookingId));
    const rows = await autoOf(bookingId);
    expect(rows.find((r) => r.trigger === "BEFORE_ARRIVAL_3D")).toMatchObject({ status: "SKIPPED", skippedReason: "DISABLED" });
    const j1 = rows.find((r) => r.trigger === "BEFORE_ARRIVAL_1D")!;
    expect(j1.status).toBe("SCHEDULED");
    expect(await act.skipAutoMessageAction(j1.id)).toEqual({ message: "Ce message ne sera pas envoyé." });
    expect(await db.autoMessage.findUniqueOrThrow({ where: { id: j1.id } })).toMatchObject({ status: "SKIPPED", skippedReason: "BY_HAND" });
    // Back on: planned again (re-opened from DISABLED); the hand-skipped one stays skipped.
    await act.setListingAutoMessagesAction(home, {}, form({ enabled: "on", ...Object.fromEntries(["BOOKING_CONFIRMED", "BEFORE_ARRIVAL_3D", "BEFORE_ARRIVAL_1D", "ARRIVAL_DAY", "MID_STAY", "DEPARTURE_DAY", "AFTER_DEPARTURE_1D"].map((t) => [`on_${t}`, "on"])) }));
    await db.$transaction((tx) => syncBookingAutoMessages(tx, bookingId));
    expect((await autoOf(bookingId)).find((r) => r.trigger === "BEFORE_ARRIVAL_3D")!.status).toBe("SCHEDULED");
    expect((await db.autoMessage.findUniqueOrThrow({ where: { id: j1.id } })).skippedReason).toBe("BY_HAND");
  });

  it("templates: codes refused, a reply created, edited and deleted", async () => {
    expect((await act.saveTemplateAction(null, {}, form({ name: `Réponse ${TAG}`, body_fr: "Votre {code_porte}" }))).fieldErrors?.body_fr).toMatch(/codes d'accès/);
    await expect(act.saveTemplateAction(null, {}, form({ name: `Réponse ${TAG}`, body_fr: "Merci {prenom?}", enabled: "on" }))).rejects.toThrow(/NEXT_REDIRECT/);
    const t = await db.messageTemplate.findFirstOrThrow({ where: { organizationId: sigma, name: `Réponse ${TAG}` } });
    expect(t.trigger).toBeNull();
    expect(await act.saveTemplateAction(t.id, {}, form({ name: `Réponse ${TAG}`, body_fr: "Merci beaucoup {prenom?}", body_en: "Thanks {prenom?}", enabled: "on" }))).toEqual({ message: "Modèle enregistré." });
    expect(await db.messageTemplate.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ bodies: { fr: "Merci beaucoup {prenom?}", en: "Thanks {prenom?}" } });
    // A second template for a moment that has one: refused.
    expect((await act.saveTemplateAction(null, {}, form({ name: `J-1 bis ${TAG}`, trigger: "BEFORE_ARRIVAL_1D", body_fr: "x" }))).error).toMatch(/déjà son modèle/);
    expect(await act.deleteTemplateAction(t.id)).toEqual({ message: "Modèle supprimé." });
  });
});

describe("who may do what", () => {
  it("refuses anonymous visitors, guests, owners, agents and an associé without double authentification", async () => {
    const anyConv = await db.conversation.findFirstOrThrow({ where: { listingId: home } });
    const anyMsg = await db.message.findFirstOrThrow({ where: { conversationId: anyConv.id } });
    const anyAuto = await db.autoMessage.findFirstOrThrow({ where: { listingId: home } });
    const anyTpl = await db.messageTemplate.findFirstOrThrow({ where: { organizationId: sigma } });
    const before = await db.message.count({ where: { conversationId: anyConv.id } });
    for (const [who, headers] of refused) {
      as(headers);
      const results = [
        await act.sendReplyAction(anyConv.id, {}, form({ channel: "WHATSAPP", text: "Pirate" })),
        await act.addNoteAction(anyConv.id, {}, form({ note: "Pirate" })),
        await act.markSentAction(anyMsg.id, "copy"),
        await act.setConversationStatusAction(anyConv.id, "CLOSED"),
        await act.assignConversationAction(anyConv.id, {}, form({ assigneeId: "" })),
        await act.markReadAction(anyConv.id),
        await act.translateAction(anyMsg.id, {}, form({ language: "fr", translation: "x" })),
        await act.openBookingConversationAction(anyConv.bookingId ?? "x"),
        await act.prepareAutoMessageAction(anyAuto.id),
        await act.skipAutoMessageAction(anyAuto.id),
        await act.saveTemplateAction(anyTpl.id, {}, form({ name: "Pirate", body_fr: "x" })),
        await act.deleteTemplateAction(anyTpl.id),
        await act.createDefaultTemplatesAction(),
        await act.setListingAutoMessagesAction(home, {}, form({})),
      ];
      for (const r of results) expect(r.error, who).toMatch(/Connectez-vous|Accès refusé|double authentification/);
    }
    expect(await db.message.count({ where: { conversationId: anyConv.id } })).toBe(before);
    expect(await db.messageTemplate.count({ where: { id: anyTpl.id } })).toBe(1);
  });

  it("another organization's associé finds none of Sigma's conversations, messages, templates, automatic messages or homes", async () => {
    as(otherAdmin.headers);
    const conv = await db.conversation.findFirstOrThrow({ where: { listingId: home } });
    const msg = await db.message.findFirstOrThrow({ where: { conversationId: conv.id } });
    const auto = await db.autoMessage.findFirstOrThrow({ where: { listingId: home } });
    const tpl = await db.messageTemplate.findFirstOrThrow({ where: { organizationId: sigma } });
    expect(await getConversation(otherAdmin.actor, conv.id)).toBeNull();
    expect((await listConversations(otherAdmin.actor, { status: "ALL" })).items).toEqual([]);
    expect((await toSendList(otherAdmin.actor)).waiting).toEqual([]);
    expect(await act.sendReplyAction(conv.id, {}, form({ channel: "WHATSAPP", text: "x" }))).toMatchObject({ error: "Conversation introuvable." });
    expect(await act.addNoteAction(conv.id, {}, form({ note: "x" }))).toMatchObject({ error: "Conversation introuvable." });
    expect(await act.setConversationStatusAction(conv.id, "CLOSED")).toMatchObject({ error: "Conversation introuvable." });
    expect(await act.markReadAction(conv.id)).toMatchObject({ error: "Conversation introuvable." });
    expect(await act.markSentAction(msg.id, "copy")).toMatchObject({ error: "Message introuvable." });
    expect(await act.translateAction(msg.id, {}, form({ language: "fr", translation: "x" }))).toMatchObject({ error: "Message introuvable." });
    expect(await act.openBookingConversationAction(conv.bookingId!)).toMatchObject({ error: "Réservation introuvable." });
    expect(await act.prepareAutoMessageAction(auto.id)).toMatchObject({ error: "Message automatique introuvable." });
    expect(await act.skipAutoMessageAction(auto.id)).toMatchObject({ error: "Message automatique introuvable." });
    expect(await act.saveTemplateAction(tpl.id, {}, form({ name: "x", body_fr: "x" }))).toMatchObject({ error: "Modèle introuvable." });
    expect(await act.deleteTemplateAction(tpl.id)).toMatchObject({ error: "Modèle introuvable." });
    expect(await act.setListingAutoMessagesAction(home, {}, form({ enabled: "on" }))).toMatchObject({ error: "Bien introuvable." });
    // Its own home, its own (empty) inbox: fine.
    expect(await act.setListingAutoMessagesAction(otherHome, {}, form({ enabled: "on" }))).toEqual({ message: "Réglage du bien enregistré." });
    expect(await db.messageTemplate.findUniqueOrThrow({ where: { id: tpl.id } })).toMatchObject({ name: tpl.name });
  });
});
