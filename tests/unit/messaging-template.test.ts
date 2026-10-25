import { describe, expect, it } from "vitest";
import { mailtoLink, whatsappLink } from "@/lib/channels/messaging/links";
import { DEFAULT_TEMPLATES } from "@/lib/messaging/defaults";
import { parseReply, parseTemplateForm } from "@/lib/messaging/form";
import { firstName, parseTemplate, pickLocale, renderTemplate, renderText } from "@/lib/messaging/template";
import { REPLY_TEMPLATES } from "@/lib/reviews/replies";

/** Messagerie (Lot 8): template syntax, rendering in the guest's language with the French fallback, escaping, links. */

describe("templates", () => {
  it("replaces placeholders, reports the required ones without a value, leaves optional ones empty", () => {
    const r = renderText("Bonjour {prenom?}, bienvenue à {logement} le {date_arrivee} ({lien_guide}).", { logement: "Riad Jasmin", date_arrivee: "12/07/2027" });
    expect(r.text).toBe("Bonjour, bienvenue à Riad Jasmin le 12/07/2027 ().");
    expect(r.missing).toEqual(["lien_guide"]);
  });

  it("writes literal braces with {{ }} and never re-expands a value", () => {
    expect(renderText("{{prenom}} = {prenom}", { prenom: "{lien_guide}" }).text).toBe("{prenom} = {lien_guide}");
    expect(renderText("Code {{1234}}", {}).text).toBe("Code {1234}");
  });

  it("cleans values: control characters and line breaks become spaces, 300 characters at most", () => {
    expect(renderText("A {nom} B", { nom: "Jean\n\u0007Dupont X" }).text).toBe("A Jean Dupont X B");
    expect(renderText("{nom}", { nom: "x".repeat(400) }).text).toHaveLength(300);
  });

  it("keeps the template's spaces, the French one before « ! ? ; : » included", () => {
    expect(renderText("Merci d'avoir choisi Sigma ! Une question ? Oui : non ; si", {}).text).toBe("Merci d'avoir choisi Sigma ! Une question ? Oui : non ; si");
    expect(renderText("Merci Sigma ! Ça va ? Note : ok", {}).text).toBe("Merci Sigma ! Ça va ? Note : ok");
    expect(renderText("Bonjour {prenom} !", { prenom: "Ana" }).text).toBe("Bonjour Ana !");
    expect(renderText("Deux  espaces", {}).text).toBe("Deux  espaces");
  });

  it("tidies only where an optional value was left empty", () => {
    expect(renderText("Bonjour {prenom?}, merci", {}).text).toBe("Bonjour, merci");
    expect(renderText("Bonjour {prenom?} !", {}).text).toBe("Bonjour !");
    expect(renderText("Merci {prenom?} pour votre avis !", {}).text).toBe("Merci pour votre avis !");
    expect(renderText("Hola {prenom?}:", {}).text).toBe("Hola:");
    expect(renderText("Bonjour {prenom?} {nom?}, bienvenue", {}).text).toBe("Bonjour, bienvenue");
    expect(renderText("{prenom?}, merci d'avoir écrit", {}).text).toBe("Merci d'avoir écrit");
    expect(renderText("A\n{prenom?}, b\nWi-Fi {wifi?}\nfin", {}).text).toBe("A\nB\nWi-Fi\nfin");
  });

  it("default and review reply templates read correctly in French, Spanish and English, with and without a first name", () => {
    const values = { logement: "Dar Rose", date_arrivee: "12/07/2027", date_depart: "15/07/2027", heure_arrivee: "15h", heure_depart: "11h", lien_guide: "LIEN", lien_enregistrement: "LIEN", lien_avis: "LIEN", wifi: "Dar-Rose", conciergerie: "+212 600 000 000", organisation: "Sigma" };
    const texts = [...DEFAULT_TEMPLATES.flatMap((t) => [t.bodies, t.subjects]), ...REPLY_TEMPLATES.map((t) => t.bodies)];
    for (const prenom of ["Ana", ""]) {
      for (const bodies of texts) {
        for (const l of ["fr", "es", "en"] as const) {
          const out = renderTemplate({ bodies }, l, { ...values, prenom }).text;
          const where = `${l} ${prenom || "(sans prénom)"}: ${out.slice(0, 60)}`;
          if (l === "fr") expect(out, where).not.toMatch(/[^\s  ][!?;:]/);
          else expect(out, where).not.toMatch(/\s[!?;:]/);
          expect(out, where).not.toMatch(/\s[,.]|^[,;:]|\n[,;:]| {2}/m);
        }
      }
    }
    expect(renderTemplate({ bodies: DEFAULT_TEMPLATES[0].bodies }, "fr", { ...values, prenom: "Ana" }).text).toContain("Merci d'avoir choisi Sigma !");
  });

  it("refuses unknown fields, unclosed braces and every access code or password", () => {
    expect(parseTemplate("Bonjour {prenom}").ok).toBe(true);
    expect(parseTemplate("Bonjour {inconnu}")).toMatchObject({ ok: false, error: expect.stringMatching(/Champ inconnu/) });
    expect(parseTemplate("Bonjour {prenom")).toMatchObject({ ok: false, error: expect.stringMatching(/non fermée/) });
    for (const f of ["code", "code_porte", "digicode", "mot_de_passe", "wifi_password", "mdp_wifi", "cle_boite"]) {
      expect(parseTemplate(`Votre {${f}}`), f).toMatchObject({ ok: false, error: expect.stringMatching(/codes d'accès/) });
    }
  });

  it("falls back to French for a missing language", () => {
    expect(pickLocale({ fr: "Bonjour", es: "Hola" }, "es")).toEqual({ locale: "es", text: "Hola" });
    expect(pickLocale({ fr: "Bonjour", es: "Hola" }, "en")).toEqual({ locale: "fr", text: "Bonjour" });
    expect(pickLocale({ fr: "Bonjour", en: "  " }, "en")).toEqual({ locale: "fr", text: "Bonjour" });
    expect(pickLocale({ fr: "Bonjour" }, "zz")).toEqual({ locale: "fr", text: "Bonjour" });
    const r = renderTemplate({ bodies: { fr: "Bonjour {prenom}", en: "Hello {prenom}" }, subjects: { fr: "Séjour à {logement}" } }, "en", { prenom: "Ana", logement: "Dar Rose" });
    expect(r).toMatchObject({ text: "Hello Ana", locale: "en", subject: "Séjour à Dar Rose", missing: [] });
  });

  it("default templates parse in every language and never name a code", () => {
    for (const t of DEFAULT_TEMPLATES) {
      for (const l of ["fr", "es", "en"] as const) {
        expect(parseTemplate(t.bodies[l]).ok, `${t.name} ${l}`).toBe(true);
        expect(parseTemplate(t.subjects[l]).ok, `${t.name} subject ${l}`).toBe(true);
      }
    }
  });

  it("first name of a full name", () => {
    expect(firstName("Lucía Fernández")).toBe("Lucía");
    expect(firstName(null)).toBe("");
  });

  it("validates the template form (French required, HH:MM time, fields checked in every language)", () => {
    expect(parseTemplateForm({ name: "J-1", trigger: "BEFORE_ARRIVAL_1D", body_fr: "Bonjour {prenom}", sendAt: "09:30", channel: "AUTO", enabled: "on" })).toMatchObject({ ok: true, input: { sendAtMinutes: 570, enabled: true, bodies: { fr: "Bonjour {prenom}" } } });
    const bad = parseTemplateForm({ name: "", trigger: "BEFORE_ARRIVAL_1D", body_es: "Hola {code}", sendAt: "25:00", channel: "AUTO" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.fieldErrors).sort()).toEqual(["body_es", "body_fr", "name", "sendAt"]);
    expect(parseReply({ channel: "NOTE", text: "x" }).ok).toBe(false);
    expect(parseReply({ channel: "AIRBNB", text: " Hola " })).toMatchObject({ ok: true, input: { text: "Hola" } });
  });
});

describe("manual links", () => {
  it("wa.me with the text encoded, Moroccan numbers with 212, null without a number", () => {
    expect(whatsappLink("06 12 34 56 78", "Bonjour & à demain ?")).toBe("https://wa.me/212612345678?text=Bonjour%20%26%20%C3%A0%20demain%20%3F");
    expect(whatsappLink("+34 600 000 001", "a\nb")).toBe("https://wa.me/34600000001?text=a%0Ab");
    expect(whatsappLink(null, "x")).toBeNull();
    expect(whatsappLink("12", "x")).toBeNull();
  });

  it("mailto with subject and CRLF body, null for a bad address", () => {
    expect(mailtoLink("ana@example.test", "Votre séjour", "L1\nL2 & co")).toBe("mailto:ana@example.test?subject=Votre%20s%C3%A9jour&body=L1%0D%0AL2%20%26%20co");
    expect(mailtoLink("ana@example.test?cc=x@y.z", "s", "b")).toBeNull();
    expect(mailtoLink("pas une adresse", "s", "b")).toBeNull();
    expect(mailtoLink(null, "s", "b")).toBeNull();
  });
});
