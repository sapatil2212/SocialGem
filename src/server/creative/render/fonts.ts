import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type { FontFamily } from "../schema";

// The fonts the renderer may use, bundled in assets/fonts (all SIL Open Font Licence, each
// folder holds its OFL.txt). They are registered with Pango once per process, so text renders
// the same on every server, whatever is installed there.

export const fontsDir = () => resolve(/* turbopackIgnore: true */ process.env.FONTS_DIR || join(process.cwd(), "assets", "fonts"));

type Face = { file: string; weights: number[] };
/** Static files list their weights; a variable file covers its whole range. */
const FACES: Record<FontFamily, Face[]> = {
  Poppins: [400, 500, 600, 700, 800].map((w) => ({ file: `poppins/Poppins-${WEIGHT_NAME(w).replace("-", "")}.ttf`, weights: [w] })),
  Inter: [{ file: "inter/Inter[opsz,wght].ttf", weights: [100, 200, 300, 400, 500, 600, 700, 800, 900] }],
  Montserrat: [{ file: "montserrat/Montserrat[wght].ttf", weights: [100, 200, 300, 400, 500, 600, 700, 800, 900] }],
  "Playfair Display": [{ file: "playfairdisplay/PlayfairDisplay[wght].ttf", weights: [400, 500, 600, 700, 800, 900] }],
  "Noto Sans Devanagari": [{ file: "notosansdevanagari/NotoSansDevanagari[wdth,wght].ttf", weights: [100, 200, 300, 400, 500, 600, 700, 800, 900] }],
  Mukta: [400, 500, 600, 700, 800].map((w) => ({ file: `mukta/Mukta-${WEIGHT_NAME(w).replace("-", "")}.ttf`, weights: [w] })),
  Hind: [400, 500, 600, 700].map((w) => ({ file: `hind/Hind-${WEIGHT_NAME(w).replace("-", "")}.ttf`, weights: [w] })),
  "Tiro Devanagari Marathi": [{ file: "tirodevanagarimarathi/TiroDevanagariMarathi-Regular.ttf", weights: [400] }],
  "Tiro Devanagari Hindi": [{ file: "tirodevanagarihindi/TiroDevanagariHindi-Regular.ttf", weights: [400] }],
};

/** Pango's names for weights, as used in a font description ("Mukta Semi-Bold 48"). */
export function WEIGHT_NAME(weight: number) {
  if (weight <= 350) return "Light";
  if (weight <= 450) return "Regular";
  if (weight <= 550) return "Medium";
  if (weight <= 650) return "Semi-Bold";
  if (weight <= 750) return "Bold";
  if (weight <= 850) return "ExtraBold";
  return "Black";
}
const PANGO_WEIGHT: Record<string, string> = { Light: "Light", Regular: "Regular", Medium: "Medium", "Semi-Bold": "Semi-Bold", Bold: "Bold", ExtraBold: "Ultra-Bold", Black: "Heavy" };

/** The nearest weight this family really has, so Pango never fakes a bold. */
export function nearestWeight(family: FontFamily, weight: number) {
  const all = FACES[family].flatMap((f) => f.weights);
  return all.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), all[0]);
}

/** The Pango font description for a family, weight and pixel size (rendered at 72 dpi, so pt = px). */
export function fontDescription(family: FontFamily, weight: number, size: number) {
  return `${family} ${PANGO_WEIGHT[WEIGHT_NAME(nearestWeight(family, weight))]} ${Math.max(1, Math.round(size * 10) / 10)}`;
}

export const allFontFiles = () => [...new Set(Object.values(FACES).flatMap((faces) => faces.map((f) => join(fontsDir(), f.file))))];

let registered: Promise<void> | null = null;
/** Registers every bundled font with Pango, once. Throws with a clear message if the folder is missing. */
export function ensureFonts() {
  registered ??= (async () => {
    const files = allFontFiles();
    const missing = files.filter((f) => !existsSync(/* turbopackIgnore: true */ f));
    if (missing.length) throw new Error(`Fonts are missing from ${fontsDir()}: ${missing.map((m) => m.slice(fontsDir().length + 1)).join(", ")}`);
    // libvips adds each fontfile to the process-wide font configuration; a tiny render does that.
    for (const fontfile of files) await sharp({ text: { text: ".", font: "Sans 8", fontfile, dpi: 72 } }).png().toBuffer();
  })().catch((error) => {
    registered = null;
    throw error;
  });
  return registered;
}
