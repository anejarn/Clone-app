import { describe, expect, it } from "vitest";
import { signatureContext } from "@/lib/checkin/crypto";
import { checkinCounts, parseArrivalTime } from "@/lib/checkin/form";
import { ipHash, normalizeRulesText, parseSignature, rulesHash, rulesStillSigned, signatureEvidence } from "@/lib/checkin/signature";
import { checkinStatus, pendingReview } from "@/lib/checkin/status";
import { parseTravelerForm, parseTravelerFormCoded, TRAVELER_ERROR_CODES, TRAVELER_ERROR_FR, travelerErrorTexts } from "@/lib/declarations/traveler-form";
import { countriesIn } from "@/lib/declarations/countries";
import { MESSAGES } from "@/lib/i18n/messages";
import { checkinUrl } from "@/lib/guide/token";
import { parseTemplate, renderText } from "@/lib/messaging/template";
import { DEFAULT_TEMPLATES } from "@/lib/messaging/defaults";
import { decryptIdentity, encryptIdentity } from "@/lib/secrets/identity";

/**
 * The online check-in's pure rules (Lot 9a): the Lot 5 fiche's validation as codes (French unchanged, every guest
 * language has every message), the counts against the booking, the arrival time, the signature of the house rules
 * and its evidence, the statuses, the link in the J-3 message.
 */

const stay = { checkIn: "2027-03-10", checkOut: "2027-03-14" };
const adult = { lastName: "Test", firstName: "Alpha", sex: "F", birthDate: "1990-01-01", nationality: "FR", documentType: "PASSPORT", documentNumber: "TEST01" };

describe("the fiche's validation as codes", () => {
  it("gives codes for the guest and the same French texts as before for the team", () => {
    const coded = parseTravelerFormCoded({}, stay);
    expect(coded.ok).toBe(false);
    if (!coded.ok) expect(coded.errors).toMatchObject({ lastName: { code: "required" }, sex: { code: "required" }, birthDate: { code: "required" }, nationality: { code: "required" } });
    const fr = parseTravelerForm({ ...adult, nationality: "XX", lastName: "x".repeat(81) }, stay);
    expect(fr).toMatchObject({ ok: false, fieldErrors: { nationality: "Pays inconnu.", lastName: "80 caractères au maximum." } });
    const en = parseTravelerFormCoded({ ...adult, lastName: "x".repeat(81) }, stay);
    if (en.ok) throw new Error("expected errors");
    expect(travelerErrorTexts(en.errors, { ...TRAVELER_ERROR_FR, tooLong: "{max} characters at most." })).toEqual({ lastName: "80 characters at most." });
  });

  it("every guest language has a message for every code", () => {
    for (const m of Object.values(MESSAGES)) for (const c of TRAVELER_ERROR_CODES) expect(m.checkin.errors[c], c).toBeTruthy();
  });

  it("a minor needs an accompanying adult, not a document", () => {
    expect(parseTravelerFormCoded({ ...adult, birthDate: "2015-05-05", documentType: "", documentNumber: "" }, stay)).toMatchObject({ ok: false, errors: { guardianId: { code: "guardianRequired" } } });
    expect(parseTravelerFormCoded({ ...adult, birthDate: "2015-05-05", documentType: "", documentNumber: "", guardianId: "trvabc" }, stay)).toMatchObject({ ok: true, isMinor: true, guardianId: "trvabc" });
  });

  it("names countries in the guest's language", () => {
    expect(countriesIn("es").find((c) => c.code === "MA")?.name).toBe("Marruecos");
    expect(countriesIn("en").find((c) => c.code === "MA")?.name).toBe("Morocco");
    expect(countriesIn("fr").find((c) => c.code === "MA")?.name).toBe("Maroc");
    expect(countriesIn("en").length).toBe(countriesIn("fr").length);
  });
});

describe("counts against the booking", () => {
  const f = (isMinor: boolean, documents = 1, submittedOnline = true) => ({ isMinor, submittedOnline, documents });
  it("needs one fiche per adult booked, at least one adult, and a document photo for each adult typed online", () => {
    expect(checkinCounts({ adults: 2, children: 1, infants: 0 }, []).problems).toEqual(["noTraveler"]);
    expect(checkinCounts({ adults: 2, children: 1, infants: 0 }, [f(false)]).problems).toEqual(["missingAdults"]);
    expect(checkinCounts({ adults: 2, children: 1, infants: 0 }, [f(false), f(false, 0)]).problems).toEqual(["missingDocument"]);
    // A team fiche needs no photo here (the team saw the document).
    expect(checkinCounts({ adults: 2, children: 1, infants: 0 }, [f(false), f(false, 0, false)]).problems).toEqual([]);
    // Minors are optional and need no photo.
    const c = checkinCounts({ adults: 2, children: 1, infants: 0 }, [f(false), f(false), f(true, 0)]);
    expect(c).toMatchObject({ expected: 3, adultsExpected: 2, recorded: 3, adultsRecorded: 2, canAdd: false, problems: [] });
  });

  it("never more fiches than guests booked", () => {
    expect(checkinCounts({ adults: 1, children: 0, infants: 0 }, [f(false)]).canAdd).toBe(false);
    expect(checkinCounts({ adults: 1, children: 0, infants: 0 }, [f(false), f(false)]).problems).toContain("tooMany");
    expect(checkinCounts({ adults: 0, children: 0, infants: 0 }, []).expected).toBe(1);
  });
});

describe("arrival time", () => {
  it("takes HH:MM between 00:00 and 23:59", () => {
    expect(parseArrivalTime("18:30")).toEqual({ ok: true, minutes: 1110 });
    expect(parseArrivalTime("00:00")).toEqual({ ok: true, minutes: 0 });
    for (const bad of ["", "24:00", "7:5", "18h30", null, undefined]) expect(parseArrivalTime(bad)).toEqual({ ok: false, code: "arrivalTime" });
  });
});

describe("signature of the house rules", () => {
  it("requires the box ticked and a full name", () => {
    expect(parseSignature({ accept: "on", fullName: "  Marta   Gómez " })).toEqual({ ok: true, fullName: "Marta Gómez" });
    expect(parseSignature({ fullName: "Marta Gómez" })).toEqual({ ok: false, errors: { accept: "accept" } });
    expect(parseSignature({ accept: "on", fullName: "M" })).toEqual({ ok: false, errors: { fullName: "signatureName" } });
    expect(parseSignature({ accept: "on", fullName: "12 34" })).toEqual({ ok: false, errors: { fullName: "signatureName" } });
    expect(parseSignature({ accept: "on", fullName: "Marta\u0007Gómez" })).toMatchObject({ ok: false });
    expect(parseSignature({ accept: "on", fullName: "x".repeat(121) })).toMatchObject({ ok: false });
  });

  it("hashes the normalized text signed: same text, same hash; another text, another hash", () => {
    const text = "Pas de fête après 22 h\nNe pas fumer à l'intérieur";
    expect(rulesHash(text)).toMatch(/^[0-9a-f]{64}$/);
    expect(rulesHash("  Pas de fête après 22 h  \r\n\r\nNe pas fumer à l'intérieur\n")).toBe(rulesHash(text));
    expect(normalizeRulesText(" a \r\n\n b ")).toBe("a\nb");
    expect(rulesHash(`${text}\nAnimaux interdits`)).not.toBe(rulesHash(text));
    expect(rulesStillSigned(rulesHash(text), text)).toBe(true);
    expect(rulesStillSigned(rulesHash(text), "Autre règlement")).toBe(false);
    expect(rulesStillSigned(null, text)).toBe(false);
  });

  it("keeps a salted hash of the IP, never the address, and a cut user agent", () => {
    const signedAt = new Date("2027-03-07T10:00:00Z");
    const e = signatureEvidence({ bookingId: "bk1", fullName: "Marta Gómez", ip: "203.0.113.7", userAgent: `Mozilla\u0000${"x".repeat(400)}`, signedAt });
    expect(e.fullName).toBe("Marta Gómez");
    expect(e.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(e)).not.toContain("203.0.113.7");
    expect(e.ipHash).not.toBe(ipHash("bk2", "203.0.113.7"));
    expect(e.userAgent.length).toBe(200);
    expect(e.userAgent).not.toContain("\u0000");
    expect(e.signedAt).toBe("2027-03-07T10:00:00.000Z");
    expect(signatureEvidence({ bookingId: "bk1", fullName: "A B", signedAt }).ipHash).toBeNull();
  });

  it("the evidence envelope is bound to its stay", () => {
    const sealed = encryptIdentity({ fullName: "Marta Gómez" }, signatureContext("org1", "bk1"));
    expect(sealed).not.toContain("Marta");
    expect(decryptIdentity(sealed, signatureContext("org1", "bk1"))).toEqual({ fullName: "Marta Gómez" });
    expect(() => decryptIdentity(sealed, signatureContext("org1", "bk2"))).toThrow();
    expect(() => decryptIdentity(sealed, signatureContext("org2", "bk1"))).toThrow();
  });
});

describe("statuses", () => {
  it("not started, in progress, received, validated", () => {
    expect(checkinStatus(null)).toBe("NOT_STARTED");
    expect(checkinStatus({ submittedAt: null, validatedAt: null })).toBe("IN_PROGRESS");
    expect(checkinStatus({ submittedAt: new Date(), validatedAt: null })).toBe("SUBMITTED");
    expect(checkinStatus({ submittedAt: null, validatedAt: new Date() })).toBe("VALIDATED");
    expect(pendingReview({ submittedOnline: true, verifiedAt: null })).toBe(true);
    expect(pendingReview({ submittedOnline: true, verifiedAt: new Date() })).toBe(false);
    expect(pendingReview({ submittedOnline: false, verifiedAt: null })).toBe(false);
  });
});

describe("the link in the J-3 message", () => {
  it("is a page of the guide link, in the guest's language", () => {
    expect(checkinUrl("https://sigma.ma/", "abc", "es")).toBe("https://sigma.ma/guide/abc/enregistrement?lang=es");
    expect(checkinUrl("https://sigma.ma", "abc")).toBe("https://sigma.ma/guide/abc/enregistrement");
  });

  it("{lien_enregistrement} is a known placeholder, used by the default J-3 template in every language", () => {
    expect(parseTemplate("Votre enregistrement : {lien_enregistrement}").ok).toBe(true);
    expect(renderText("{lien_enregistrement}", { lien_enregistrement: "https://x/guide/t/enregistrement" }).text).toBe("https://x/guide/t/enregistrement");
    const j3 = DEFAULT_TEMPLATES.find((t) => t.trigger === "BEFORE_ARRIVAL_3D")!;
    for (const text of Object.values(j3.bodies)) {
      expect(text).toContain("{lien_enregistrement}");
      expect(parseTemplate(text).ok).toBe(true);
    }
  });
});
