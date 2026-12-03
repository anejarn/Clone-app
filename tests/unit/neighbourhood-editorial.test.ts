import { describe, expect, it } from "vitest";
import { GUEST_LOCALES } from "@/lib/i18n/locales";
import { NEIGHBOURHOODS } from "@/lib/neighbourhoods";
import { MAX_BODY, MAX_INTRO, paragraphs } from "@/lib/site/neighbourhood";
import { EDITORIAL_SLUGS, editorialText } from "@/lib/site/neighbourhood-editorial";

describe("neighbourhood editorial texts", () => {
  it("cover every neighbourhood the site knows, in the seven languages, within the back-office limits", () => {
    expect([...EDITORIAL_SLUGS].sort()).toEqual(NEIGHBOURHOODS.map((n) => n.slug).sort());
    for (const l of GUEST_LOCALES) {
      for (const { slug } of NEIGHBOURHOODS) {
        const t = editorialText(slug, l);
        expect(t, `${l}/${slug}`).toBeDefined();
        expect(t!.intro.length, `${l}/${slug} intro`).toBeGreaterThan(40);
        expect(t!.intro.length, `${l}/${slug} intro`).toBeLessThanOrEqual(MAX_INTRO);
        expect(t!.body.length, `${l}/${slug} body`).toBeLessThanOrEqual(MAX_BODY);
        expect(paragraphs(t!.body).length, `${l}/${slug} paragraphs`).toBe(2);
      }
    }
  });

  it("are in their own language: no French text copied into another language", () => {
    for (const l of GUEST_LOCALES.filter((x) => x !== "fr")) {
      for (const { slug } of NEIGHBOURHOODS) expect(editorialText(slug, l)!.intro, `${l}/${slug}`).not.toBe(editorialText(slug, "fr")!.intro);
    }
  });

  it("an unknown place has none", () => {
    expect(editorialText("nulle-part", "fr")).toBeUndefined();
  });
});
