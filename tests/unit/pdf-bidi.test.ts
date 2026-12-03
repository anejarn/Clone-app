import { describe, expect, it } from "vitest";
import { hasRtl, rtlRuns } from "@/lib/pdf/bidi";

/** The runs of a right-to-left line, as drawn from the left (lib/pdf/bidi.ts): the Arabic PDFs' reading order. */
const visual = (s: string) => rtlRuns(s).map((r) => `${r.rtl ? "R" : "L"}:${r.text}`);

describe("a right-to-left line cut into runs", () => {
  it("Arabic alone is one run, left to the font to shape and reverse", () => {
    expect(visual("جدول الأعمال")).toEqual(["R:جدول الأعمال"]);
    expect(hasRtl("جدول")).toBe(true);
    expect(hasRtl("Ordre du jour 2027")).toBe(false);
  });

  it("amounts, dates, times and phone numbers stay left to right, whole", () => {
    expect(visual("المجموع: 2 450,50 MAD")).toEqual(["L:2 450,50 MAD", "R:المجموع: "]);
    expect(visual("من 10/01/2027 إلى 15/01/2027")).toEqual(["L:15/01/2027", "R: إلى ", "L:10/01/2027", "R:من "]);
    expect(visual("الساعة 18:30")).toEqual(["L:18:30", "R:الساعة "]);
    expect(visual("الهاتف +212600000201")).toEqual(["L:+212600000201", "R:الهاتف "]);
    expect(visual("النصاب: 66,67 % من الحصص")).toEqual(["R: من الحصص", "L:66,67 %", "R:النصاب: "]);
  });

  it("a Latin name keeps its words in order inside the Arabic line", () => {
    expect(visual("الشريك: Atlas Cars")).toEqual(["L:Atlas Cars", "R:الشريك: "]);
    expect(visual("سنديك الملكية المشتركة Résidence Les Orangers · مراكش")).toEqual(["R: · مراكش", "L:Résidence Les Orangers", "R:سنديك الملكية المشتركة "]);
  });

  it("brackets are mirrored with the Arabic, kept as typed with the Latin they follow", () => {
    // Around Latin after Arabic: the brackets belong to the Arabic line, each mirrored so the pair still encloses.
    expect(visual("المبلغ (MAD)")).toEqual(["R:(", "L:MAD", "R:المبلغ )"]);
    expect(visual("(تاريخ الخدمة)")).toEqual(["R:)تاريخ الخدمة("]);
    expect(visual("Transfert aéroport (10:30)")).toEqual(["L:Transfert aéroport (10:30)"]);
    // A run with Arabic letters keeps its typing order (the font reverses it), brackets already mirrored.
    expect(visual("[x] Pression vérifiée (2 صور)")).toEqual(["R: صور(", "L:2", "R:) ", "L:[x] Pression vérifiée"]);
  });

  it("punctuation alone is reversed here (the font would not)", () => {
    expect(visual("A12 ·-")).toEqual(["R:-· ", "L:A12"]);
    // Between Latin or numbers, it stays with them.
    expect(visual("A12 ·- B7")).toEqual(["L:A12 ·- B7"]);
  });

  it("a Latin line in an Arabic document is one left-to-right run", () => {
    expect(visual("Budget 2027.pdf")).toEqual(["L:Budget 2027.pdf"]);
    expect(visual("")).toEqual([]);
  });
});
