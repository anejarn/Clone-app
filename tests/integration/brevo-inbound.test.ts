import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashInboundToken } from "@/lib/server/channels/email/address";
import { inboundLimits } from "@/lib/server/channels/email/limits";
import { db } from "@/lib/server/db";
import { encryptSecret } from "@/lib/secrets/access-codes";

/** POST /api/inbound-email/brevo/<token> (Brevo « Inbound parsing »): off without BREVO_INBOUND_SECRET, secret checked first. */

const { POST } = await import("@/app/api/inbound-email/brevo/[token]/route");
const ORIGIN = "http://localhost:3100";
const SECRET = "brevo-webhook-secret-for-tests";
const TAG = `brevo-${Date.now()}`;
const token = randomBytes(32).toString("base64url");
let org: string;

const item = (id: string) => ({
  MessageId: `<${id}@example.test>`,
  From: { Name: "Plateforme", Address: "noreply@example.test" },
  To: [{ Address: "resa@in.sigma.test" }],
  Subject: "Un message sans réservation",
  SentAtDate: new Date().toUTCString(),
  RawTextBody: "Bonjour, ceci n'est pas une réservation.",
});

const post = (body: unknown, headers: Record<string, string> = { authorization: `Bearer ${SECRET}`, "content-type": "application/json" }, t = token) =>
  POST(new Request(`${ORIGIN}/api/inbound-email/brevo/${t}`, { method: "POST", body: JSON.stringify(body), headers }), { params: Promise.resolve({ token: t }) });

beforeAll(async () => {
  org = (await db.organization.create({ data: { name: "Réception Brevo", slug: TAG } })).id;
  await db.organization.update({
    where: { id: org },
    data: { inboundEmailTokenHash: hashInboundToken(token), inboundEmailTokenEnc: encryptSecret(token, { organizationId: org, purpose: "inbound-email-token" }), inboundEmailTokenIssuedAt: new Date() },
  });
});
beforeEach(() => {
  inboundLimits.reset();
  process.env.BREVO_INBOUND_SECRET = SECRET;
});
afterAll(async () => {
  delete process.env.BREVO_INBOUND_SECRET;
  if (!org) return;
  await db.inboundEmail.deleteMany({ where: { organizationId: org } });
  await db.auditLog.deleteMany({ where: { organizationId: org } });
  await db.organization.delete({ where: { id: org } });
});

describe("Brevo inbound webhook", () => {
  it("answers 404 while BREVO_INBOUND_SECRET is not set", async () => {
    delete process.env.BREVO_INBOUND_SECRET;
    expect((await post({ items: [item("a")] })).status).toBe(404);
  });

  it("refuses a missing or wrong secret before looking at the token", async () => {
    expect((await post({ items: [item("a")] }, { "content-type": "application/json" })).status).toBe(401);
    expect((await post({ items: [item("a")] }, { authorization: "Bearer wrong", "content-type": "application/json" })).status).toBe(401);
    expect((await post({ items: [item("a")] }, { authorization: `Bearer ${SECRET}`, "content-type": "application/json" }, "x".repeat(43))).status).toBe(404);
  });

  it("checks the body", async () => {
    expect((await post({ items: [] })).status).toBe(400);
    expect((await post({ items: [item("a")] }, { authorization: `Bearer ${SECRET}`, "content-type": "text/plain" })).status).toBe(415);
  });

  it("stores each item through the booking e-mail flow, once (Message-ID)", async () => {
    const id = `${TAG}-1`;
    const res = await post({ items: [item(id), item(`${TAG}-2`)] }, { "x-sigma-webhook-secret": SECRET, "content-type": "application/json" });
    expect(res.status).toBe(202);
    const { results } = await res.json();
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ id: expect.any(String), duplicate: false });
    const again = await (await post({ items: [item(id)] })).json();
    expect(again.results[0]).toMatchObject({ id: results[0].id, duplicate: true });
    expect(await db.inboundEmail.count({ where: { organizationId: org } })).toBe(2);
  });
});
