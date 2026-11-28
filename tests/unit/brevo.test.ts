import { describe, expect, it, vi } from "vitest";
import { brevoItems, brevoItemToMime, BrevoPayloadError } from "@/lib/channels/email/brevo";
import { header, parseMessage } from "@/lib/channels/email/mime";
import { createNotifier } from "@/lib/notifications";
import { BREVO_API_URL, BrevoNotifier, type FetchLike } from "@/lib/notifications/brevo";

const ok = { ok: true, status: 201, json: async () => ({ messageId: "<x@brevo>" }) };

describe("Brevo transactional e-mail", () => {
  it("is used only when BREVO_API_KEY and EMAIL_FROM are set, and delivers e-mail only", () => {
    expect(createNotifier({ BREVO_API_KEY: "k" }).name).toBe("none");
    expect(createNotifier({ EMAIL_FROM: "a@sigma.ma" }).name).toBe("none");
    const n = createNotifier({ BREVO_API_KEY: "k", EMAIL_FROM: "reservations@sigma.ma" });
    expect(n.name).toBe("brevo");
    expect(n.channels).toEqual(["email"]);
  });

  it("posts the message to Brevo's API with the key in the api-key header", async () => {
    const fetch = vi.fn<FetchLike>(async () => ok);
    const n = new BrevoNotifier({ apiKey: "secret-key", from: { email: "reservations@sigma.ma", name: "Sigma" }, replyTo: "contact@sigma.ma", fetch });
    expect(await n.send({ kind: "invitation", to: { email: "amine@example.ma", name: "Amine" }, subject: "Invitation", text: "Bonjour" })).toEqual({ delivered: true, channel: "email" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(BREVO_API_URL);
    expect(init.method).toBe("POST");
    expect(init.headers["api-key"]).toBe("secret-key");
    expect(JSON.parse(init.body)).toEqual({
      sender: { email: "reservations@sigma.ma", name: "Sigma" },
      to: [{ email: "amine@example.ma", name: "Amine" }],
      replyTo: { email: "contact@sigma.ma" },
      subject: "Invitation",
      textContent: "Bonjour",
      tags: ["invitation"],
    });
  });

  it("is not delivered without an address, for WhatsApp only, on an HTTP error or a network error", async () => {
    const fetch = vi.fn<FetchLike>(async () => ok);
    const n = new BrevoNotifier({ apiKey: "k", from: { email: "a@sigma.ma" }, fetch });
    const none = { delivered: false, channel: null };
    expect(await n.send({ kind: "k", to: { phone: "+212600000000" }, subject: "s", text: "t" })).toEqual(none);
    expect(await n.send({ kind: "k", to: { email: "a@b.ma" }, subject: "s", text: "t", channels: ["whatsapp"] })).toEqual(none);
    expect(fetch).not.toHaveBeenCalled();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    fetch.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) });
    expect(await n.send({ kind: "k", to: { email: "a@b.ma" }, subject: "s", text: "t" })).toEqual(none);
    fetch.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await n.send({ kind: "k", to: { email: "a@b.ma" }, subject: "s", text: "t" })).toEqual(none);
    // Logs never hold the address or the text.
    expect(err.mock.calls.flat().join(" ")).not.toMatch(/a@b\.ma/);
    err.mockRestore();
  });
});

describe("Brevo inbound parsing → MIME", () => {
  const item = {
    MessageId: "<abc123@mail.airbnb.com>",
    From: { Name: "Airbnb Réservations", Address: "automated@airbnb.com" },
    To: [{ Name: null, Address: "resa@in.sigma.ma" }],
    Subject: "Réservation confirmée - Arrivée le 12 déc.",
    SentAtDate: "Sat, 28 Nov 2026 10:00:00 +0000",
    RawTextBody: "Bonjour,\nVotre réservation est confirmée. Montant : 1 250 €",
    RawHtmlBody: "<p>Bonjour,</p><p>Votre réservation est <b>confirmée</b>.</p>",
  };

  it("writes an item back as a message the booking e-mail parser reads", () => {
    const m = parseMessage(brevoItemToMime(item));
    expect(m.subject).toBe(item.Subject);
    expect(m.from).toMatchObject({ address: "automated@airbnb.com" });
    expect(m.messageId).toBe("abc123@mail.airbnb.com");
    expect(m.date?.toISOString()).toBe("2026-11-28T10:00:00.000Z");
    expect(m.text).toContain("Montant : 1 250 €");
    expect(m.htmlText).toContain("confirmée");
  });

  it("keeps HTML-only messages, and never lets a field inject a header", () => {
    const m = parseMessage(brevoItemToMime({ ...item, RawTextBody: "", Subject: "Hello\r\nBcc: x@evil.test", MessageId: "id-1" }));
    expect(m.subject).toBe("Hello Bcc: x@evil.test");
    expect(header(m.headers, "bcc")).toBeNull();
    expect(m.messageId).toBe("id-1");
    expect(m.text).toContain("confirmée");
  });

  it("checks the webhook body", () => {
    expect(brevoItems({ items: [item] })).toHaveLength(1);
    for (const bad of [null, {}, { items: [] }, { items: "x" }, { items: [null] }, { items: Array(51).fill(item) }]) expect(() => brevoItems(bad)).toThrow(BrevoPayloadError);
  });
});
