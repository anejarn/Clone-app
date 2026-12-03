/**
 * Right-to-left text for the Arabic PDFs (lib/pdf/fonts.ts). pdf-lib draws a string left to right in one font; the
 * font library shapes an Arabic string and puts its glyphs in visual order, but knows nothing of a line that mixes
 * Arabic with dates, amounts or Latin names. This cuts such a line into runs — Arabic (right to left) or Latin and
 * numbers (left to right) — and gives them in the order they are drawn from the left. A small subset of the Unicode
 * bidirectional algorithm, enough for the documents' lines: one paragraph, base direction right to left, no nesting.
 * Pure.
 */

export interface BidiRun {
  text: string;
  rtl: boolean;
}

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
const LETTER = /\p{L}/u;
const DIGIT = /[0-9]/;
/** Inside a number: « 1 234,50 », « 15/01/2027 », « 18:30 », « +212600000201 ». */
const IN_NUMBER = /[.,/:\-   ]/;
const MIRROR: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "«": "»", "»": "«", "<": ">", ">": "<" };

export const hasRtl = (text: string) => RTL_CHAR.test(text);

type Dir = "L" | "R" | "N";

/** The runs of a right-to-left line, in drawing order (leftmost first). */
export function rtlRuns(text: string): BidiRun[] {
  const chars = Array.from(text);
  const dirs: Dir[] = chars.map((c) => (RTL_CHAR.test(c) ? "R" : DIGIT.test(c) || LETTER.test(c) ? "L" : "N"));
  // A number keeps its separators, its sign and its « % ».
  for (let i = 0; i < chars.length; i++) {
    if (!DIGIT.test(chars[i])) continue;
    if (i > 0 && dirs[i - 1] === "N" && /[+\-]/.test(chars[i - 1]) && (i < 2 || dirs[i - 2] !== "L")) dirs[i - 1] = "L";
    if (IN_NUMBER.test(chars[i + 1] ?? "") && DIGIT.test(chars[i + 2] ?? "")) dirs[i + 1] = "L";
    if (chars[i + 1] === "%") dirs[i + 1] = "L";
    else if (/[   ]/.test(chars[i + 1] ?? "") && chars[i + 2] === "%") dirs[i + 1] = dirs[i + 2] = "L";
  }
  // A pair of brackets around Latin or numbers, after Latin or a number or opening the line, stays with them:
  // « Transfert (10:30) », « [x] Pression vérifiée ».
  const open: number[] = [];
  for (let i = 0; i < chars.length; i++) {
    if (dirs[i] !== "N") continue;
    if (chars[i] === "(" || chars[i] === "[") open.push(i);
    else if (chars[i] === ")" || chars[i] === "]") {
      const o = open.pop();
      if (o === undefined) continue;
      const inside = dirs.slice(o + 1, i);
      let before = o - 1;
      while (before >= 0 && dirs[before] === "N") before--;
      // Around Arabic, the pair belongs to the line whatever stands next to it: « Pression (2 صور) ».
      if (inside.includes("R")) dirs[o] = dirs[i] = "R";
      else if (inside.includes("L") && (before < 0 || dirs[before] === "L")) dirs[o] = dirs[i] = "L";
    }
  }
  // What is neither (spaces, punctuation) follows the line — right to left — unless Latin or numbers surround it.
  for (let i = 0; i < chars.length; i++) {
    if (dirs[i] !== "N") continue;
    let j = i;
    while (j < chars.length && dirs[j] === "N") j++;
    const d: Dir = i > 0 && dirs[i - 1] === "L" && j < chars.length && dirs[j] === "L" ? "L" : "R";
    for (let k = i; k < j; k++) dirs[k] = d;
    i = j - 1;
  }
  const runs: BidiRun[] = [];
  for (let i = 0; i < chars.length; i++) {
    const rtl = dirs[i] === "R";
    const last = runs[runs.length - 1];
    if (last && last.rtl === rtl) last.text += chars[i];
    else runs.push({ text: chars[i], rtl });
  }
  for (const r of runs) {
    if (!r.rtl) continue;
    const mirrored = Array.from(r.text, (c) => MIRROR[c] ?? c);
    // The font library reverses a run that holds Arabic letters; one of punctuation only is reversed here.
    r.text = (RTL_CHAR.test(r.text) ? mirrored : mirrored.reverse()).join("");
  }
  return runs.reverse();
}
