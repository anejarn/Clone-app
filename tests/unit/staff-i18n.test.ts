import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS } from "@/lib/admin/sections";
import { LRI, PDI } from "@/lib/i18n/bidi";
import { isStaffLocale, plural, STAFF_LOCALES, staffDate, staffDateTime, staffLocale, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { dayHeadingText, fill } from "@/lib/i18n/staff/text";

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
