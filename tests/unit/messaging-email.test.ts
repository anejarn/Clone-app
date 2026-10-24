import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseBookingEmail } from "@/lib/channels/email";
import { guestMessageText, isGuestMessageSubject, ownText, readInboxEmail } from "@/lib/channels/messaging/email-inbox";
import { detectLanguage } from "@/lib/translation";

/**
 * Messagerie (Lot 8): which received e-mails become inbox messages, on anonymized samples (tests/fixtures/email/,
 * written by generate.py: fictional names, codes and Sigma's own wording). Booking e-mails stay for Lot 7b.
 */

const dir = join(__dirname, "../fixtures/email");
const read = (f: string) => {
  const raw = new Uint8Array(readFileSync(join(dir, f)));
  return readInboxEmail(raw, parseBookingEmail(raw));
};

describe("platform guest messages", () => {
  it("Airbnb (French): code, guest name and the quoted words", () => {
    expect(read("airbnb-message-fr.eml")).toEqual({ kind: "PLATFORM_MESSAGE", platform: "AIRBNB", code: "HMTEST1234", guestName: "Camille Testeur", subject: "Nouveau message de Camille Testeur", text: "Bonjour ! Pouvons-nous arriver vers 13 h ? Merci." });
  });

  it("Airbnb (English, Lot 7b's sample): the reservation code from the text", () => {
    expect(read("airbnb-message-en.eml")).toMatchObject({ kind: "PLATFORM_MESSAGE", platform: "AIRBNB", code: "HMTEST5678", guestName: "Jordan Example", text: "Hi! Can we drop our bags early?" });
  });

  it("Booking.com: the booking number and what follows « wrote: » up to the footer", () => {
    expect(read("booking-message-en.eml")).toMatchObject({ kind: "PLATFORM_MESSAGE", platform: "BOOKING", code: "4012345678", guestName: null, text: "Is there a parking space near the riad?\nWe arrive by car." });
  });

  it("booking e-mails are not messages", () => {
    for (const f of ["airbnb-confirmation-fr.eml", "booking-cancellation-es.eml", "agoda-confirmation-en.eml", "tripcom-modification-fr.eml", "unknown-platform-fr.eml", "airbnb-fwd-gmail-fr.eml"]) expect(read(f), f).toBeNull();
  });

  it("subjects in three languages", () => {
    for (const s of ["Nouveau message de Camille", "New message from Jordan", "Nuevo mensaje de Lucía", "Re: Nouveau message de Camille", "Jordan sent you a message", "Vous avez reçu un nouveau message", "Message from guest"]) expect(isGuestMessageSubject(s), s).toBe(true);
    for (const s of ["Réservation confirmée - Camille arrive le 12 juil.", "Your payout was sent", "Laissez un avis"]) expect(isGuestMessageSubject(s), s).toBe(false);
  });
});

describe("direct e-mails", () => {
  it("a guest's e-mail: sender, subject, own text without the quoted reply, the attachment", () => {
    const r = read("guest-direct-fr.eml");
    expect(r).toMatchObject({ kind: "DIRECT", fromName: "Ana Exemple", fromAddress: "ana.exemple@example.test", subject: "Question sur le parking", text: "Bonjour,\n\nY a-t-il un parking près du riad ? Je joins le plan.\n\nAna" });
    expect(r?.kind === "DIRECT" && r.attachments.map((a) => [a.filename, a.contentType, a.bytes.byteLength])).toEqual([["plan.png", "image/png", 70]]);
  });

  it("automatic mailings, no-reply senders and bounces are left out; a plain e-mail is in", () => {
    expect(read("newsletter-bulk-en.eml")).toBeNull();
    const msg = (h: string) => {
      const raw = new TextEncoder().encode(`${h}\r\nSubject: Hello\r\nMessage-ID: <x@y.test>\r\n\r\nHello there, a question.`);
      return readInboxEmail(raw, parseBookingEmail(raw));
    };
    expect(msg("From: noreply@shop.test")).toBeNull();
    expect(msg("From: MAILER-DAEMON@mx.test")).toBeNull();
    expect(msg("From: a@b.test\r\nAuto-Submitted: auto-replied")).toBeNull();
    expect(msg("From: a@b.test\r\nX-Spam-Flag: YES")).toBeNull();
    expect(msg("From: Bob <bob@b.test>")).toMatchObject({ kind: "DIRECT", fromAddress: "bob@b.test", text: "Hello there, a question." });
  });

  it("text helpers", () => {
    expect(ownText("Merci !\n\nOn Mon, Jul 12, 2027 at 10:00 Sigma wrote:\n> old")).toBe("Merci !");
    expect(guestMessageText("Header\nX a écrit :\nHola\nResponder")).toBe("Hola");
    expect(detectLanguage("Hola, ¿podemos llegar mañana por la tarde? Gracias")).toBe("es");
    expect(detectLanguage("Bonjour, est-ce que nous pouvons arriver demain ? Merci")).toBe("fr");
    expect(detectLanguage("Hi, can we drop the bags tomorrow? Thanks")).toBe("en");
    expect(detectLanguage("OK")).toBeNull();
  });
});
