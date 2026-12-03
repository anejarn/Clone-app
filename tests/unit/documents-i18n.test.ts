import { describe, expect, it } from "vitest";
import { DOC_LOCALES, docLocale, docMessages, fill, pdfLocale, pdfMessages, pdfMonthLabel, pdfPercent } from "@/lib/i18n/documents";
import { staffErrorText } from "@/lib/i18n/staff/errors";
import { renderResidentReportPdf, type ResidentReportInput } from "@/lib/resident/report-pdf";
import { renderConvocationPdf, renderMinutesPdf, renderReminderPdf, type AssemblyPdfInput } from "@/lib/syndic/pdf";
import { tally } from "@/lib/syndic/votes";
import { pdfText } from "../support/pdf-text";

/**
 * V2 completion: the e-mails and PDFs sent to partners, copropriétaires, residents and owners follow the recipient's
 * language (lib/i18n/documents) — French, Arabic, English, Spanish; an Arabic PDF is the French one (documented).
 */

function entries(o: unknown, prefix = ""): [string, string][] {
  if (typeof o === "string") return [[prefix, o]];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => entries(v, prefix ? `${prefix}.${k}` : k));
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("documents' catalogs", () => {
  it("every language has exactly the French keys and placeholders, none empty; no organization named", () => {
    const ref = new Map(entries(docMessages("fr")));
    expect(DOC_LOCALES).toEqual(["fr", "ar", "en", "es"]);
    for (const l of DOC_LOCALES) {
      const cat = entries(docMessages(l));
      expect(cat.map(([k]) => k).sort(), l).toEqual([...ref.keys()].sort());
      for (const [k, v] of cat) {
        expect(v.trim(), `${l}:${k}`).not.toBe("");
        expect(placeholders(v), `${l}:${k}`).toEqual(placeholders(ref.get(k)!));
      }
      expect(JSON.stringify(docMessages(l))).not.toMatch(/Sigma/);
    }
  });

  it("e-mails and PDF labels are written in Arabic; each language has its own PDF labels", () => {
    for (const [k, v] of entries(docMessages("ar").mail)) if (!k.endsWith(".file")) expect(/[؀-ۿ]/.test(v), k).toBe(true);
    for (const [k, v] of entries(pdfMessages("ar"))) expect(/[؀-ۿ]/.test(v), k).toBe(true);
    expect(pdfLocale("ar")).toBe("ar");
    expect(pdfLocale("es")).toBe("es");
    expect(pdfMonthLabel("2026-10", "ar")).toBe("أكتوبر 2026");
    expect(pdfMessages("en")).not.toBe(pdfMessages("fr"));
    // English and Spanish translate the PDF labels: only a few words are the same in both languages (« Photos », « Date »…).
    const fr = new Map(entries(pdfMessages("fr")));
    for (const l of ["en", "es"] as const) {
      const all = entries(pdfMessages(l));
      const same = all.filter(([k, v]) => v === fr.get(k));
      expect(same.length, l).toBeLessThan(12);
      for (const [k, v] of same) expect(v.replace(/\{\w+\}/g, "").trim().split(/\s+/).length, `${l}:${k}`).toBeLessThanOrEqual(3);
    }
  });

  it("the recipient's language: the first valid candidate, else French", () => {
    expect(docLocale("es", "ar")).toBe("es");
    expect(docLocale(null, undefined, "ar")).toBe("ar");
    expect(docLocale("de", "", null)).toBe("fr");
    expect(docLocale()).toBe("fr");
  });

  it("months and percentages of a PDF", () => {
    expect(pdfMonthLabel("2026-10", "fr")).toBe("octobre 2026");
    expect(pdfMonthLabel("2026-10", "en")).toBe("October 2026");
    expect(pdfMonthLabel("2026-10", "es")).toBe("octubre de 2026");
    expect(pdfPercent(6667, "en")).toBe("66.67%");
    expect(pdfPercent(5000, "es")).toBe("50 %");
  });

  it("an e-mail's text is filled in the recipient's language", () => {
    const vars = { copro: "Résidence Atlas", label: "Provisions T1 2027", amount: "1 250,00 MAD", date: "31/01/2027" };
    expect(fill(docMessages("fr").mail.syndic.call.text, vars)).toContain("Votre part : 1 250,00 MAD, à régler avant le 31/01/2027");
    expect(fill(docMessages("en").mail.syndic.call.subject, vars)).toBe("Résidence Atlas: call for charges Provisions T1 2027");
    expect(fill(docMessages("es").mail.syndic.call.text, vars)).toContain("Su parte: 1 250,00 MAD");
    expect(fill(docMessages("ar").mail.syndic.call.text, vars)).toContain("1 250,00 MAD");
    expect(fill(docMessages("en").mail.partner.job.body, { org: "Atlas", ref: "RS-1", title: "Leak", when: fill(docMessages("en").mail.partner.job.when, { date: "02/12/2026", window: "09:00–12:00" }) })).toBe("Atlas entrusts you with a job at a resident's home (ref. RS-1): Leak on 02/12/2026 (09:00–12:00).");
  });
});

const assembly: AssemblyPdfInput = {
  organization: { name: "Atlas Syndic", legalName: "Atlas Syndic SARL", ice: "001234567000089" },
  copropriete: { name: "Résidence Atlas", address: "12 avenue Hassan II", city: "Marrakech" },
  assembly: { title: "AG ordinaire 2027", kind: "ORDINARY", scheduledAt: new Date("2027-03-15T17:00:00Z"), place: "Salle commune", visioUrl: null, voteOpensAt: new Date("2027-03-01T08:00:00Z"), voteClosesAt: new Date("2027-03-15T17:00:00Z"), quorumBps: 5000 },
  resolutions: [
    { position: 1, title: "Approbation des comptes", description: "", keyName: "Charges générales", majority: "SIMPLE", thresholdBps: null, headcountBps: null },
    { position: 2, title: "Travaux de façade", description: "Devis joint.", keyName: "Charges générales", majority: "DOUBLE", thresholdBps: 6667, headcountBps: 5000 },
  ],
  documents: ["Comptes 2026"],
  maxProxiesPerHolder: 3,
};
const at = new Date("2027-03-16T10:00:00Z");

describe("the syndic's PDFs in the recipient's language", () => {
  it("convocation: French by default (with the proxy mention and its limit), English, Spanish, Arabic", async () => {
    const fr = pdfText(await renderConvocationPdf({ ...assembly, addressee: { name: "Mme Alami", lots: ["A1", "A2"] } }, at));
    expect(fr).toContain("Convocation à l'assemblée générale ordinaire");
    expect(fr).toContain("Destinataire : Mme Alami (lots A1, A2)");
    expect(fr).toContain("Syndic de la copropriété Résidence Atlas");
    expect(fr).toContain("Double majorité : au moins 66,67 % des tantièmes et 50 % des copropriétaires");
    expect(fr).toMatch(/Pouvoir : vous pouvez donner pouvoir/);
    expect(fr).toMatch(/pouvoirs de 3 copropriétaires au plus/);
    expect(fr).toMatch(/à faire valider par un juriste/);
    const en = pdfText(await renderConvocationPdf({ ...assembly, addressee: { name: "Mme Alami", lots: ["A1"] } }, at, "en"));
    expect(en).toContain("Notice of the ordinary general meeting");
    expect(en).toContain("Addressee: Mme Alami (lot A1)");
    expect(en).toMatch(/Date and time: 15\/03\/2027 at \d{2}:00/);
    expect(en).toMatch(/at least 66\.67% of the shares/);
    expect(en).toMatch(/to be validated by a lawyer/);
    // What people typed is never translated.
    expect(en).toContain("2. Travaux de façade");
    const es = pdfText(await renderConvocationPdf(assembly, at, "es"));
    expect(es).toContain("Convocatoria a la junta general ordinaria");
    expect(es).toContain("Orden del día");
    // Arabic: Arabic labels in their own font; the names and dates typed in Latin letters are still there.
    const ar = pdfText(await renderConvocationPdf({ ...assembly, addressee: { name: "Mme Alami", lots: ["A1", "A2"] } }, at, "ar"));
    expect(ar).not.toMatch(/Convocation|Ordre du jour/);
    expect(ar).toContain("Mme Alami");
    expect(ar).toContain("A1, A2");
    // Without a limit given (older callers), no proxy mention.
    expect(pdfText(await renderConvocationPdf({ ...assembly, maxProxiesPerHolder: null }, at))).not.toMatch(/Pouvoir :/);
  });

  it("procès-verbal: proxies listed and counted, in French, English and Spanish; results frozen before proxies still print", async () => {
    const r1 = tally({ majority: "SIMPLE", quorumBps: 5000, totalWeight: 1000, totalOwners: 4, votes: [{ lotId: "A1", ownerId: "a", choice: "FOR", weight: 400 }, { lotId: "A2", ownerId: "b", choice: "FOR", weight: 300, byProxy: true }, { lotId: "A3", ownerId: "c", choice: "AGAINST", weight: 100 }] });
    const r2 = tally({ majority: "DOUBLE", thresholdBps: 6667, headcountBps: 5000, quorumBps: 5000, totalWeight: 1000, totalOwners: 4, votes: [{ lotId: "A1", ownerId: "a", choice: "FOR", weight: 400 }] });
    const input = { ...assembly, closedAt: new Date("2027-03-15T17:05:00Z"), lotsTotal: 4, results: [{ ...r1, position: 1 }, { ...r2, position: 2 }], proxies: [{ lot: "A2", giver: "M. Bennani", holder: "Mme Alami", voted: true }, { lot: "A4", giver: "M. Chraibi", holder: "Me Karim (avocat)", voted: false }] };
    const fr = pdfText(await renderMinutesPdf(input, at));
    expect(fr).toContain("Procès-verbal de l'assemblée générale");
    expect(fr).toMatch(/3 lots ont voté \(800 \/ 1000 tantièmes\)\. Dont par pouvoir : 1 lot\(s\), 300 tantièmes\. Résultat : Adoptée\./);
    expect(fr).toMatch(/1 lot a voté \(400 \/ 1000 tantièmes\)\. Copropriétaires pour : 1 \/ 4\. Résultat : Rejetée \(quorum non atteint\)\./);
    expect(fr).toContain("Pouvoirs");
    expect(fr).toContain("Lot A2 : M. Bennani a donné pouvoir à Mme Alami");
    expect(fr).toContain("Lot A4 : M. Chraibi a donné pouvoir à Me Karim (avocat) (le mandataire n'a pas voté)");
    const en = pdfText(await renderMinutesPdf(input, at, "en"));
    expect(en).toContain("Minutes of the general meeting");
    expect(en).toMatch(/Of which by proxy: 1 lot\(s\), 300 shares\. Result: Adopted\./);
    expect(en).toContain("Lot A2: M. Bennani gave a proxy to Mme Alami");
    const es = pdfText(await renderMinutesPdf(input, at, "es"));
    expect(es).toContain("Acta de la junta general");
    expect(es).toContain("Poderes");
    // A result frozen before the proxies existed has no proxy count: nothing is printed about them.
    const { proxyLots: _l, proxyWeight: _w, ...old } = r1;
    void _l;
    void _w;
    const before = pdfText(await renderMinutesPdf({ ...input, results: [{ ...(old as typeof r1), position: 1 }], proxies: [] }, at));
    expect(before).not.toMatch(/par pouvoir|Pouvoirs/);
    expect(before).toMatch(/3 lots ont voté \(800 \/ 1000 tantièmes\)\. Résultat : Adoptée\./);
  });

  it("reminder letter in the copropriétaire's language, amounts and dates in the project's formats", async () => {
    const d = { organization: assembly.organization, copropriete: assembly.copropriete, owner: { name: "Mr Smith" }, level: 2, sentAt: new Date("2027-04-20T09:00:00Z"), amountDueCents: 245_050, lines: [{ callLabel: "Provisions T1 2027", lotNumber: "A1", dueDate: "2027-01-31", outstandingCents: 245_050 }] };
    const fr = pdfText(await renderReminderPdf(d, at));
    expect(fr).toContain("Relance n° 2 - charges de copropriété impayées");
    expect(fr).toContain("2 450,50 MAD");
    const en = pdfText(await renderReminderPdf(d, at, "en"));
    expect(en).toContain("Reminder no. 2 - unpaid co-ownership charges");
    expect(en).toContain("For the attention of Mr Smith");
    expect(en).toContain("31/01/2027");
    expect(en).toContain("2 450,50 MAD");
    expect(pdfText(await renderReminderPdf(d, at, "es"))).toContain("Total pendiente");
    // Arabic: its own font for the Arabic text; names, dates and amounts stay readable left to right, as typed.
    const arBytes = await renderReminderPdf(d, at, "ar");
    const ar = pdfText(arBytes);
    expect(ar).not.toMatch(/Relance|Total/);
    expect(ar).toContain("Mr Smith");
    expect(ar).toContain("31/01/2027");
    expect(ar).toContain("2 450,50 MAD");
    expect(Buffer.from(arBytes).toString("latin1")).toMatch(/\/FontName \/[A-Z]{6}\+Cairo|Cairo-(Regular|Bold)/);
    expect(Buffer.from(await renderReminderPdf(d, at)).toString("latin1")).not.toContain("Cairo");
  });
});

describe("the resident / owner report PDF", () => {
  const report: ResidentReportInput = {
    organization: { name: "Atlas Conciergerie" },
    reference: "RS-ABC123",
    kindLabel: pdfMessages("en").report.kind.MAINTENANCE,
    title: "Chaudière en panne",
    copropriete: { name: "Riad des Orangers", address: "3 derb Sidi", city: "Marrakech" },
    lot: "",
    residentName: "John Owner",
    serviceDate: "2026-12-10",
    window: "09:00–12:00",
    doneAt: new Date("2026-12-10T10:30:00Z"),
    doneBy: "Plomberie Atlas",
    checklist: [{ label: "Pression vérifiée", checked: true, photos: 2 }],
    workNote: "Pièce remplacée.",
    photos: [],
    amountCents: 85_000,
    owner: true,
  };

  it("in English for an owner of a managed home: « Owner », no lot; French for a resident with a lot", async () => {
    const en = pdfText(await renderResidentReportPdf(report, at, "en"));
    expect(en).toContain("Job report");
    expect(en).toContain("Owner: John Owner");
    expect(en).toContain("Riad des Orangers - 3 derb Sidi, Marrakech");
    expect(en).toMatch(/Done on: 10\/12\/2026 at \d{2}:30 by Plomberie Atlas/);
    expect(en).toContain("Amount billed: 850,00 MAD");
    expect(en).toContain("[x] Pression vérifiée (2 photos)");
    expect(en).toContain("Remarks");
    const fr = pdfText(await renderResidentReportPdf({ ...report, kindLabel: pdfMessages("fr").report.kind.MAINTENANCE, owner: false, lot: "Lot A12 · Bâtiment B · étage 3" }, at));
    expect(fr).toContain("Rapport d'intervention");
    expect(fr).toContain("Résident : John Owner");
    expect(fr).toContain("Marrakech · Lot A12 · Bâtiment B · étage 3");
    expect(fr).toMatch(/Réalisé le : 10\/12\/2026 à \d{2}:30 par Plomberie Atlas/);
    const es = pdfText(await renderResidentReportPdf({ ...report, kindLabel: pdfMessages("es").report.kind.MAINTENANCE }, at, "es"));
    expect(es).toContain("Propietario: John Owner");
    expect(es).toContain("Importe facturado: 850,00 MAD");
  });
});

describe("field validation messages of the syndic and residents' forms for the team (ar / en)", () => {
  it("« Libellé : 1 à 160 caractères. » and the like follow the member's language, values kept", () => {
    expect(staffErrorText("Libellé : 1 à 160 caractères.", "en")).toBe("Label: 1 to 160 characters.");
    expect(staffErrorText("Libellé : 1 à 160 caractères.", "ar")).toBe("التسمية: من 1 إلى 160 حرف.");
    expect(staffErrorText("Fournisseur : 1 à 160 caractères.", "en")).toBe("Supplier: 1 to 160 characters.");
    expect(staffErrorText("Numéro de facture : 60 caractères au maximum.", "en")).toBe("Invoice number: 60 characters at most.");
    expect(staffErrorText("Nom de la copropriété : 2 à 160 caractères.", "ar")).toBe("اسم الملكية المشتركة: من 2 إلى 160 حرف.");
    expect(staffErrorText("Nom du mandataire : 2 à 120 caractères.", "en")).toBe("Proxy holder's name: 2 to 120 characters.");
    expect(staffErrorText("Texte de la résolution : 4000 caractères au maximum.", "en")).toBe("Resolution text: 4000 characters at most.");
    expect(staffErrorText("Indiquez la raison de l'annulation (500 caractères au plus).", "en")).toBe("Give the reason for the cancellation (500 characters at most).");
    expect(staffErrorText("Observations : 4000 caractères au maximum.", "ar")).toMatch(/[؀-ۿ]/);
  });

  it("every message of lib/server/syndic's and lib/server/resident's text() helpers is translated", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const messages = ["lib/server/syndic", "lib/server/resident"].flatMap((dir) => readdirSync(dir).flatMap((f) => [...readFileSync(`${dir}/${f}`, "utf8").matchAll(/\btext\([^;\n]*?, \d+, \d+, "((?:[^"\\]|\\.)*)"\)/g)].map((m) => JSON.parse(`"${m[1]}"`) as string)));
    expect(messages.length).toBeGreaterThan(30);
    for (const m of new Set(messages)) {
      expect(staffErrorText(m, "en"), m).not.toBe(m);
      expect(staffErrorText(m, "ar"), m).toMatch(/[؀-ۿ]/);
      expect(staffErrorText(m, "fr"), m).toBe(m);
    }
  });

  it("messages built with values (keys, notice, proxies limit) are translated, values kept; unknown ones stay French", () => {
    expect(staffErrorText("Les tantièmes de la clé « Ascenseur » ne font pas 1000 : corrigez-les avant de continuer.", "en")).toBe("The shares (tantièmes) of the key « Ascenseur » do not add up to 1000: correct them before going on.");
    expect(staffErrorText("Ce mandataire détient déjà le nombre maximal de pouvoirs (3, paramètre de la copropriété).", "en")).toBe("This holder already has the maximum number of proxies (3, a parameter of the co-ownership).");
    expect(staffErrorText("Délai de convocation trop court : l'assemblée doit avoir lieu au moins 15 jours après l'envoi (paramètre de la copropriété).", "ar")).toMatch(/15/);
    // An unknown label is never half translated.
    expect(staffErrorText("Champ inconnu : 3 à 20 caractères.", "en")).toBe("Champ inconnu : 3 à 20 caractères.");
    expect(staffErrorText("Pouvoir introuvable.", "en")).toBe("Proxy not found.");
  });
});
