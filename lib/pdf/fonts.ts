import fontkit from "@pdf-lib/fontkit";
import { StandardFonts, type PDFDocument } from "pdf-lib";
import { Writer } from "../finance/statement-pdf";

/**
 * The page writer of a document in its reader's language. Latin languages: pdf-lib's standard Helvetica. Arabic: the
 * same Helvetica for dates, amounts and Latin names, plus Cairo (SIL Open Font License, lib/pdf/fonts/OFL.txt) for the
 * Arabic text, embedded as a subset; the writer then lays the page out right to left (lib/pdf/bidi.ts). Cairo's
 * letters are whole glyphs joined by substitution only — what pdf-lib can draw; a font that places dots and vowels
 * by positioning (Noto Naskh, Amiri) comes out broken.
 */

let cairo: Promise<[Uint8Array, Uint8Array]> | undefined;

async function cairoBytes(): Promise<[Uint8Array, Uint8Array]> {
  cairo ??= (async () => {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "lib", "pdf", "fonts");
    return [new Uint8Array(await readFile(join(dir, "Cairo-Regular.ttf"))), new Uint8Array(await readFile(join(dir, "Cairo-Bold.ttf")))] as [Uint8Array, Uint8Array];
  })();
  return cairo;
}

export async function pdfWriter(doc: PDFDocument, locale: string = "fr"): Promise<Writer> {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  if (locale !== "ar") return new Writer(doc, font, bold);
  doc.registerFontkit(fontkit);
  const [regular, heavy] = await cairoBytes();
  return new Writer(doc, font, bold, { font: await doc.embedFont(regular, { subset: true }), bold: await doc.embedFont(heavy, { subset: true }) });
}
