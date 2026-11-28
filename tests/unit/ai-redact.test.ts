import { describe, expect, it } from "vitest";
import { Redactor } from "@/lib/ai/redact";

/** Lot 13: nothing sensitive leaves for the AI provider (loi 09-08), and the values come back in the answer. */

const redact = (text: string, known = {}) => {
  const r = new Redactor(known);
  return { r, out: r.redact(text) };
};

describe("Redactor: known values", () => {
  it("replaces a guest's full name and each of its parts, whatever the case, and restores them", () => {
    const { r, out } = redact("Bonjour, je suis Jean-Pierre Dupont. DUPONT arrive demain ; jean-pierre aussi.", { names: ["Jean-Pierre Dupont"] });
    expect(out).not.toMatch(/dupont|jean-pierre/i);
    expect(out).toContain("[NOM_1]");
    expect(r.restore(out)).toBe("Bonjour, je suis Jean-Pierre Dupont. DUPONT arrive demain ; jean-pierre aussi.");
    expect(r.count).toBeGreaterThanOrEqual(2);
  });

  it("doesn't replace a name inside another word", () => {
    const { out } = redact("Ali est arrivé. Le salon est calme.", { names: ["Ali"] });
    expect(out).toBe("[NOM_1] est arrivé. Le salon est calme.");
  });

  it("replaces the home's exact address, codes, Wi-Fi password, document numbers, phones and e-mails it is given", () => {
    const { r, out } = redact("Adresse : 12 Derb Sidi Ahmed, Médina. Code 4589B, wifi Rose!2024, passeport ZX9081726, tel 0612345678, mail a.b@ex.com", {
      addresses: ["12 Derb Sidi Ahmed"],
      codes: ["4589B"],
      wifiPasswords: ["Rose!2024"],
      documents: ["ZX9081726"],
      phones: ["+212 6 12 34 56 78"],
      emails: ["a.b@ex.com"],
    });
    for (const secret of ["Derb Sidi Ahmed", "4589B", "Rose!2024", "ZX9081726", "0612345678", "a.b@ex.com"]) expect(out).not.toContain(secret);
    expect(r.leaks(out)).toBe(false);
    expect(r.restore(out)).toContain("12 Derb Sidi Ahmed");
    expect(r.restore(out)).toContain("Rose!2024");
  });

  it("the same value always gets the same placeholder", () => {
    const { out } = redact("Marie ? oui Marie.", { names: ["Marie"] });
    expect(out).toBe("[NOM_1] ? oui [NOM_1].");
  });

  it("is idempotent: redacting a redacted text changes nothing", () => {
    const { r, out } = redact("Appelez Paul au +33 6 11 22 33 44, code 1234.", { names: ["Paul"] });
    expect(r.redact(out)).toBe(out);
  });
});

describe("Redactor: patterns, without knowing the values", () => {
  it.each([
    ["e-mail", "Écrivez à guest.name+riad@gmail.com svp", "guest.name+riad@gmail.com"],
    ["Moroccan phone", "Mon numéro : +212 6 61 23 45 67.", "+212 6 61 23 45 67"],
    ["national phone", "Appelez le 06.61.23.45.67", "06.61.23.45.67"],
    ["French phone", "tel 0033 6 12 34 56 78", "0033 6 12 34 56 78"],
    ["UK phone with brackets", "call +44 (0)20 7946 0958 please", "7946 0958"],
    ["card number", "ma carte 4970 1012 3456 7890", "4970 1012 3456 7890"],
    ["RIB", "RIB 011 780 0000123456789012 34", "0000123456789012"],
    ["guide link", "Votre guide : https://sigma.ma/guide/9f8e7d6c5b4a?x=1.", "9f8e7d6c5b4a"],
    ["passport after the word", "Passeport n° 19AB12345 expire en 2030", "19AB12345"],
    ["passport in English", "my passport number is X1234567", "X1234567"],
    ["Moroccan CIN", "CIN : BE123456", "BE123456"],
    ["CIN alone", "Pièce BJ45678 jointe", "BJ45678"],
    ["Spanish DNI", "DNI 12345678Z", "12345678Z"],
    ["NIE", "mi NIE es X1234567L", "X1234567L"],
    ["passport MRZ", "P<FRADUPONT<<JEAN<PIERRE<<<<<<<<<<<<<<<<<<<<", "DUPONT<<JEAN"],
    ["door code", "Le code de la porte est 4589", "4589"],
    ["key box", "boîte à clés : 0712", "0712"],
    ["digicode with letters", "digicode A1B2#", "A1B2#"],
    ["Spanish code", "el código es 7788", "7788"],
    ["Wi-Fi password after a colon", "Wi-Fi password: Riad2024!", "Riad2024!"],
    ["French password", "le mot de passe du wifi est Sunset-88", "Sunset-88"],
    ["password right after the word", "password RoseRiad99", "RoseRiad99"],
    ["street address", "Nous logeons au 14 rue de la Kasbah, Marrakech", "rue de la Kasbah"],
    ["street then number", "Avenue Mohammed V n° 120", "Mohammed V"],
    ["medina lane", "C'est dans Derb Sidi Bouloukat près de la place", "Sidi Bouloukat"],
  ])("%s", (_label, text, secret) => {
    const { r, out } = redact(text);
    expect(out).not.toContain(secret);
    expect(r.restore(out)).toBe(text);
  });

  it("keeps what the AI needs: dates, times, amounts, counts, common words", () => {
    const text = "Arrivée le 12/03/2027 vers 14:30, 2 adultes et 3 enfants, 1 250 MAD par nuit. La climatisation ne marche pas, le wifi est lent, le mot de passe est faux.";
    expect(redact(text).out).toBe(text);
  });

  it("dates written with dots are kept", () => {
    expect(redact("départ le 15.04.2027").out).toBe("départ le 15.04.2027");
  });

  it("a code word with no digit after it isn't a code", () => {
    expect(redact("Le code ne marche pas").out).toBe("Le code ne marche pas");
  });

  it("restores placeholders the model wrote a little differently, and leaves unknown ones", () => {
    const { r, out } = redact("Contact: x@y.org", {});
    expect(out).toBe("Contact: [EMAIL_1]");
    expect(r.restore("Kontakt: [ email_1 ] / [TEL_9]")).toBe("Kontakt: x@y.org / [TEL_9]");
  });

  it("restore(only) puts back only the kinds asked", () => {
    const { r, out } = redact("Merci Sophie, rappelez le 0661234567", { names: ["Sophie"] });
    expect(r.restore(out, ["NOM"])).toBe("Merci Sophie, rappelez le [TEL_1]");
  });

  it("lists the placeholders of a text", () => {
    expect(Redactor.placeholdersIn("a [NOM_1] b [CODE_2]")).toEqual(["[NOM_1]", "[CODE_2]"]);
  });

  it("a long guest message: nothing sensitive is left", () => {
    const known = { names: ["Emma Watson"], phones: ["+44 7700 900123"], emails: ["emma@example.co.uk"], addresses: ["7 Derb Lalla Azzouna"], codes: ["2580"], wifiPasswords: ["Medina#42"] };
    const text =
      "Hi, this is Emma Watson (emma@example.co.uk, +44 7700 900 123). We arrived at 7 Derb Lalla Azzouna but the key box code 2580 doesn't work and the wifi password Medina#42 neither. My passport is 533380006. Thanks, Emma";
    const { r, out } = redact(text, known);
    for (const s of ["Emma", "Watson", "emma@", "7700", "Azzouna", "2580", "Medina#42", "533380006"]) expect(out).not.toContain(s);
    expect(r.leaks(out)).toBe(false);
    expect(r.restore(out)).toBe(text);
  });
});
