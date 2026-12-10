// Colour maths shared by the planner (choosing readable colours) and QA (checking them).

export function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const hexOf = ([r, g, b]: [number, number, number]) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(rgb: [number, number, number]) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string | [number, number, number], b: string | [number, number, number]) {
  const la = luminance(typeof a === "string" ? rgbOf(a) : a);
  const lb = luminance(typeof b === "string" ? rgbOf(b) : b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
export const isDark = (hex: string) => luminance(rgbOf(hex)) < 0.35;

/** The more readable of near-black and near-white on this colour. */
export const readableOn = (bg: string) => (contrast("#111111", bg) >= contrast("#ffffff", bg) ? "#111111" : "#ffffff");

/** Mixes towards white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number) {
  const [r, g, b] = rgbOf(hex);
  const t = amount > 0 ? 255 : 0;
  const k = Math.abs(amount);
  return hexOf([r + (t - r) * k, g + (t - g) * k, b + (t - b) * k]);
}

/** `fg` if it reads on `bg` at the given ratio, otherwise black or white. */
export const ensureReadable = (fg: string, bg: string, ratio = 4.5) => (contrast(fg, bg) >= ratio ? fg : readableOn(bg));
