import { describe, expect, it } from "vitest";
import { parseGuestFlagForm, parseRetentionDays, retentionCutoff } from "@/lib/guest-flags/form";
import { parseGuideReviewForm, parsePlatformReviewForm, parseReplyForm } from "@/lib/reviews/form";
import { replyLanguage } from "@/lib/reviews/ai-draft";
import { renderReply, REPLY_TEMPLATES, templatesFor } from "@/lib/reviews/replies";
import { summarizeBySource } from "@/lib/reviews/summary";
import { decryptFlagNote, encryptFlagNote, guestFlagKeys } from "@/lib/secrets/guest-flags";
import { guestKey } from "@/lib/secrets/messaging";
import { SecretDecryptError } from "@/lib/secrets/access-codes";

/** Reviews (Lot 9b) and the internal list of guests with a problem (Lot 9c): pure rules, keys, encryption. */

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("reviews", () => {
  it("the guide's form: a rating 1–5, an optional comment of 2 000 characters", () => {
    expect(parseGuideReviewForm({ rating: "4", comment: "  Très bien\r\nmerci " })).toEqual({ ok: true, input: { rating: 4, body: "Très bien\nmerci" } });
    expect(parseGuideReviewForm({ rating: "5" })).toEqual({ ok: true, input: { rating: 5, body: "" } });
    expect(parseGuideReviewForm({ rating: "6", comment: "x".repeat(2001) })).toEqual({ ok: false, errors: { rating: true, comment: true } });
    expect(parseGuideReviewForm({ rating: "4.5" })).toEqual({ ok: false, errors: { rating: true } });
    expect(parseGuideReviewForm({ rating: "3", comment: "a\u0000b" })).toEqual({ ok: false, errors: { comment: true } });
  });

  it("a platform's review typed in: source, home, rating, date not in the future, optional code", () => {
    const today = day("2026-11-20");
    const ok = parsePlatformReviewForm({ source: "AIRBNB", listingId: "lst_1", rating: "5", date: "2026-11-18", body: "Super", reviewerName: "Anna", platformRef: "hm123abc", locale: "en" }, today);
    expect(ok).toEqual({ ok: true, input: { source: "AIRBNB", listingId: "lst_1", rating: 5, body: "Super", day: day("2026-11-18"), reviewerName: "Anna", platformRef: "HM123ABC", locale: "en" } });
    const bad = parsePlatformReviewForm({ source: "SITE", listingId: "", rating: "0", date: "2026-11-21", platformRef: "a b" }, today);
    expect(bad).toMatchObject({ ok: false, fieldErrors: { source: expect.any(String), listingId: expect.any(String), rating: expect.any(String), date: expect.stringContaining("futur"), platformRef: expect.any(String) } });
  });

  it("replies: templates by tone, rendered in the review's language, French as fallback; never empty", () => {
    expect(templatesFor(2)[0].id).toBe("negative");
    expect(templatesFor(5)[0].id).toBe("positive");
    const positive = REPLY_TEMPLATES.find((t) => t.id === "positive")!;
    expect(renderReply(positive, "es", { prenom: "Lucía", logement: "Riad Yasmine", organisation: "Sigma" })).toBe(
      "¡Muchas gracias Lucía por esta opinión tan bonita! Todo el equipo está encantado de que haya disfrutado de su estancia en Riad Yasmine. Esperamos recibirle de nuevo en Marrakech.\nSigma",
    );
    // No first name (a platform review without a name): the optional placeholder disappears cleanly.
    expect(renderReply(REPLY_TEMPLATES.find((t) => t.id === "thanks")!, "ja", { prenom: null, logement: "x", organisation: "Sigma" })).toBe("Merci pour votre avis\u202f!\nSigma");
    expect(renderReply(REPLY_TEMPLATES.find((t) => t.id === "thanks")!, "de", { prenom: null, logement: "x", organisation: "Sigma" })).toBe("Vielen Dank für Ihre Bewertung!\nSigma");
    expect(parseReplyForm({ reply: "  " })).toMatchObject({ ok: false });
    expect(parseReplyForm({ reply: "Merci !" })).toEqual({ ok: true, reply: "Merci !" });
  });

  it("the AI draft replies in the review's language (Lot 13)", () => {
    expect(replyLanguage("es", "x")).toBe("es");
    expect(replyLanguage(null, "We loved the riad and the terrace, thank you for the welcome")).toBe("en");
    expect(replyLanguage(null, "ok")).toBe("fr");
  });

  it("the dashboard's split by source", () => {
    const s = summarizeBySource([
      { rating: 5, source: "SITE", count: 2 },
      { rating: 3, source: "GUIDE", count: 1 },
      { rating: 4, source: "AIRBNB", count: 3 },
    ]);
    expect(s.all).toMatchObject({ count: 6, averageHundredths: 417 });
    expect(s.bySource.map((x) => [x.source, x.count, x.averageHundredths])).toEqual([
      ["SITE", 2, 500],
      ["GUIDE", 1, 300],
      ["AIRBNB", 3, 400],
    ]);
  });
});

describe("guests with a problem", () => {
  const org = "org_sigma";

  it("keys: normalised, keyed per organization and separate from the messaging's", () => {
    const a = guestFlagKeys({ email: " Ana@Example.TEST ", phone: "+34 611 000 314" }, org);
    const b = guestFlagKeys({ email: "ana@example.test", phone: "0034611000314" }, org);
    expect(a.emailKey).toMatch(/^email:[0-9a-f]{64}$/);
    expect(a.emailKey).toBe(b.emailKey);
    // "+34 611…" and "0034 611…" are the same number (E.164, lib/phone.ts).
    expect(a.phoneKey).toBe(b.phoneKey);
    expect(guestFlagKeys({ phone: "+34 611 000 314" }, org).phoneKey).toBe(a.phoneKey);
    expect(guestFlagKeys({ email: "ana@example.test" }, "org_other").emailKey).not.toBe(a.emailKey);
    expect(a.emailKey).not.toBe(guestKey("email", "ana@example.test", org));
    expect(guestFlagKeys({ email: "pas-une-adresse", phone: "123" }, org)).toEqual({ emailKey: null, phoneKey: null });
  });

  it("the note is encrypted and bound to its organization and entry", () => {
    const env = encryptFlagNote("Solde de 1 200 MAD non réglé.", { organizationId: org, flagId: "f1" });
    expect(env).toMatch(/^v1\./);
    expect(env).not.toContain("Solde");
    expect(decryptFlagNote(env, { organizationId: org, flagId: "f1" })).toBe("Solde de 1 200 MAD non réglé.");
    expect(() => decryptFlagNote(env, { organizationId: org, flagId: "f2" })).toThrow(SecretDecryptError);
    expect(() => decryptFlagNote(env, { organizationId: "org_other", flagId: "f1" })).toThrow(SecretDecryptError);
  });

  it("the form: a category, a factual note, a date in the stay and not in the future, the confirmation", () => {
    const bounds = { today: day("2026-11-20"), earliest: day("2026-11-10") };
    expect(parseGuestFlagForm({ category: "DAMAGE", note: " Table cassée ", incidentDate: "2026-11-12", factual: "on" }, bounds)).toEqual({ ok: true, input: { category: "DAMAGE", note: "Table cassée", incidentDate: day("2026-11-12") } });
    expect(parseGuestFlagForm({ category: "RUDE", note: "", incidentDate: "2026-11-21" }, bounds)).toMatchObject({
      ok: false,
      fieldErrors: { category: expect.any(String), note: expect.any(String), incidentDate: expect.stringContaining("futur"), factual: expect.any(String) },
    });
    expect(parseGuestFlagForm({ category: "OTHER", note: "x".repeat(501), incidentDate: "2026-11-09", factual: "on" }, bounds)).toMatchObject({ ok: false, fieldErrors: { note: expect.any(String), incidentDate: expect.any(String) } });
  });

  it("retention: 30 to 3 650 days, cut-off by the incident's day", () => {
    expect(parseRetentionDays("730")).toEqual({ ok: true, days: 730 });
    expect(parseRetentionDays("29")).toMatchObject({ ok: false });
    expect(parseRetentionDays("3651")).toMatchObject({ ok: false });
    expect(retentionCutoff(day("2026-11-20"), 730)).toEqual(day("2024-11-20"));
  });
});
