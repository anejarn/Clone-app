import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS } from "@/lib/admin/sections";
import { LRI, PDI } from "@/lib/i18n/bidi";
import { isStaffLocale, plural, STAFF_LOCALES, staffDate, staffDateTime, staffLocale, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { STAFF_ERRORS, staffErrorText } from "@/lib/i18n/staff/errors";
import { STAFF_ERROR_TEMPLATES } from "@/lib/i18n/staff/errors/templates";
import { FIELD_TEXTS, fieldErrorText } from "@/lib/i18n/staff/fields";
import { dayHeadingText, fill } from "@/lib/i18n/staff/text";
import { AppError } from "@/lib/server/errors";

/** The team back-office's languages: French (source), Arabic (right to left) and English, with the same keys. */

function entries(o: unknown, prefix = ""): [string, string][] {
  if (typeof o === "string") return [[prefix, o]];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => entries(v, prefix ? `${prefix}.${k}` : k));
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("staff catalogs", () => {
  const ref = new Map(entries(staffMessages("fr")));

  it("every language has exactly the French keys, none empty", () => {
    for (const l of STAFF_LOCALES) {
      const cat = entries(staffMessages(l));
      expect(cat.map(([k]) => k).sort(), l).toEqual([...ref.keys()].sort());
      expect(cat.filter(([, v]) => v.trim() === "").map(([k]) => k), l).toEqual([]);
    }
  });

  it("every translation uses the French placeholders (a count may be written out in a singular form)", () => {
    for (const l of STAFF_LOCALES) {
      for (const [k, v] of entries(staffMessages(l))) {
        const fr = placeholders(ref.get(k)!);
        const own = placeholders(v);
        if (k.endsWith(".one")) expect(own.every((p) => fr.includes(p)), `${l} ${k}`).toBe(true);
        else expect(own, `${l} ${k}`).toEqual(fr);
      }
    }
  });

  it("names every back-office section, and Arabic is written in Arabic", () => {
    for (const l of STAFF_LOCALES) for (const s of ADMIN_SECTIONS) expect(staffMessages(l).nav[s.href], `${l} ${s.href}`).toBeTruthy();
    const ar = staffMessages("ar");
    expect(ar.nav["/admin/ma-journee"]).toBe("يومي");
    for (const k of ["dashboard.hello", "myDay.intro", "tasks.status.TODO", "indicators.title"]) {
      expect(/[؀-ۿ]/.test(entries(ar).find(([key]) => key === k)![1]), k).toBe(true);
    }
  });

  it("the stored language falls back to French", () => {
    expect(staffLocale("ar")).toBe("ar");
    expect(staffLocale("es")).toBe("fr");
    expect(staffLocale(null)).toBe("fr");
    expect(isStaffLocale("en")).toBe(true);
    expect(staffMessages(undefined).nav["/admin"]).toBe("Tableau de bord");
  });
});

describe("staff formatting", () => {
  it("plurals: French singular for 0 and 1, English and Arabic for 1 only", () => {
    const fr = staffMessages("fr").common.tasks;
    expect(plural(fr, 0)).toBe("0 tâche");
    expect(plural(fr, 2)).toBe("2 tâches");
    expect(plural(staffMessages("en").common.tasks, 0, "en")).toBe("0 tasks");
    expect(plural(staffMessages("ar").common.tasks, 3, "ar")).toBe("المهام: 3");
    expect(fill("Bonjour {name}", { name: "Amine" })).toBe("Bonjour Amine");
  });

  it("dates JJ/MM/AAAA and amounts in MAD in every language, isolated in Arabic", () => {
    const day = new Date("2026-11-24T00:00:00Z");
    expect(staffDate(day, "fr")).toBe("24/11/2026");
    expect(staffDate(day, "en")).toBe("24/11/2026");
    expect(staffDate(day, "ar")).toBe(`${LRI}24/11/2026${PDI}`);
    const at = new Date("2026-11-24T14:05:00Z"); // Marrakech is UTC+0 since 20/09/2026
    expect(staffDateTime(at, "fr")).toBe("24/11/2026 à 14:05");
    expect(staffDateTime(at, "en")).toBe("24/11/2026 at 14:05");
    expect(staffDateTime(at, "ar")).toBe(`${LRI}24/11/2026${PDI} ${LRI}14:05${PDI}`);
    expect(staffMad(125_050, "fr")).toBe("1 250,50 MAD");
    expect(staffMad(125_050, "ar")).toBe(`${LRI}1 250,50 MAD${PDI}`);
    expect(staffMad(125_000, "en")).toBe("MAD 1,250");
    expect(staffMad(-5, "en")).toBe("-MAD 0.05");
    expect(staffNumber("20,5 %", "en")).toBe("20.5%");
    expect(staffNumber("20,5 %", "fr")).toBe("20,5 %");
  });

  it("day headings in each language", () => {
    const tasks = (l: "fr" | "ar" | "en") => staffMessages(l).tasks;
    expect(dayHeadingText("2026-11-30", "2026-11-30", tasks("fr"), "fr")).toBe("Aujourd'hui · Lundi 30/11/2026");
    expect(dayHeadingText("2026-12-01", "2026-11-30", tasks("en"), "en")).toBe("Tomorrow · Tuesday 01/12/2026");
    expect(dayHeadingText("2026-12-02", "2026-11-30", tasks("ar"), "ar")).toBe(`الأربعاء ${LRI}02/12/2026${PDI}`);
  });
});

describe("lib/server's errors for the team", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));
  const thrown = new Set(
    files("lib/server").flatMap((f) => [...readFileSync(f, "utf8").matchAll(/new AppError\(\s*\d+,\s*"[A-Z0-9_]+",\s*"((?:[^"\\]|\\.)*)"\s*\)/g)].map((m) => JSON.parse(`"${m[1]}"`) as string)),
  );

  it("every fixed message thrown in lib/server is translated, and only those", () => {
    expect(thrown.size).toBeGreaterThan(200);
    expect([...thrown].filter((m) => !(m in STAFF_ERRORS.fr))).toEqual([]);
    expect(Object.keys(STAFF_ERRORS.fr).filter((m) => !thrown.has(m))).toEqual([]);
    for (const [m, v] of Object.entries(STAFF_ERRORS.fr)) expect(v).toBe(m);
    for (const l of STAFF_LOCALES) {
      expect(Object.keys(STAFF_ERRORS[l]).sort(), l).toEqual(Object.keys(STAFF_ERRORS.fr).sort());
      expect(Object.values(STAFF_ERRORS[l]).filter((v) => v.trim() === ""), l).toEqual([]);
    }
    expect(Object.values(STAFF_ERRORS.ar).every((v) => /[؀-ۿ]/.test(v))).toBe(true);
  });

  it("a message is translated for the member's language; unknown or outside a request, it stays French", () => {
    expect(staffErrorText("Tâche introuvable.", "ar")).toBe("المهمة غير موجودة.");
    expect(staffErrorText("Tâche introuvable.", "en")).toBe("Task not found.");
    expect(staffErrorText("Message construit 12.", "en")).toBe("Message construit 12.");
    expect(new AppError(404, "NOT_FOUND", "Tâche introuvable.").message).toBe("Tâche introuvable.");
  });

  it("field validation messages of lib/admin/*-form.ts follow the member's language", () => {
    expect(fieldErrorText("Titre : champ obligatoire", "en")).toBe("Title: required field");
    expect(fieldErrorText("Adresse : 200 caractères au maximum", "ar")).toBe("العنوان: 200 حرف على الأكثر");
    expect(fieldErrorText("Titre : champ obligatoire", "fr")).toBe("Titre : champ obligatoire");
    expect(fieldErrorText("Message inconnu", "en")).toBe("Message inconnu");
    for (const [k, v] of Object.entries({ ...FIELD_TEXTS.LABELS, ...FIELD_TEXTS.RESTS })) {
      expect(placeholders(v.en), k).toEqual(placeholders(k));
      expect(placeholders(v.ar), k).toEqual(placeholders(k));
    }
  });

  it("messages built with values are translated from their template, values kept", () => {
    expect(staffErrorText("12 photos au maximum par tâche.", "en")).toBe("12 photos at most per task.");
    expect(staffErrorText("10/2026 est déjà clôturé.", "ar")).toBe("10/2026 مُقفل بالفعل.");
    expect(staffErrorText("Ce logement accueille 4 voyageurs au maximum (adultes et enfants).", "en")).toBe("This home takes 4 guests at most (adults and children).");
    expect(staffErrorText("12 photos au maximum par tâche.", "fr")).toBe("12 photos au maximum par tâche.");
    for (const t of STAFF_ERROR_TEMPLATES) {
      for (const l of STAFF_LOCALES) expect(placeholders(t[l]), `${l} ${t.fr}`).toEqual(placeholders(t.fr));
      expect(/[؀-ۿ]/.test(t.ar), t.fr).toBe(true);
    }
  });

  it("every browser-tab title is translated", () => {
    const titles = new Set(files("app/admin").flatMap((f) => [...readFileSync(f, "utf8").matchAll(/staffTitle\("([^"]+)"\)/g)].map((m) => m[1])));
    expect(titles.size).toBeGreaterThan(60);
    expect([...titles].filter((t) => !(t in staffMessages("fr").titles))).toEqual([]);
    for (const [k, v] of Object.entries(staffMessages("fr").titles)) expect(v).toBe(k);
  });
});
