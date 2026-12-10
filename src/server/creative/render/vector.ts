import type { Layer } from "../schema";

// Vector layers drawn as SVG: shapes, icons and decorative patterns. All sizes are in output
// pixels (already scaled), so strokes stay crisp at 2× export.

type Shape = Extract<Layer, { type: "shape" }>;
type Icon = Extract<Layer, { type: "icon" }>;
type Decoration = Extract<Layer, { type: "decoration" }>;

const svg = (w: number, h: number, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

export function shapeSvg(layer: Shape, w: number, h: number, scale: number) {
  const stroke = layer.stroke && layer.strokeWidth ? ` stroke="${layer.stroke}" stroke-width="${layer.strokeWidth * scale}"` : "";
  const inset = layer.stroke ? (layer.strokeWidth * scale) / 2 : 0;
  switch (layer.shape) {
    case "rect": {
      const r = Math.min(layer.radius * scale, w / 2, h / 2);
      return svg(w, h, `<rect x="${inset}" y="${inset}" width="${w - 2 * inset}" height="${h - 2 * inset}" rx="${r}" ry="${r}" fill="${layer.fill}"${stroke}/>`);
    }
    case "ellipse":
      return svg(w, h, `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2 - inset}" ry="${h / 2 - inset}" fill="${layer.fill}"${stroke}/>`);
    case "line":
      return svg(w, h, `<line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="${layer.fill}" stroke-width="${Math.max(1, (layer.strokeWidth || 2) * scale)}" stroke-linecap="round"/>`);
    case "gradient": {
      // Solid at the opposite edge, fading out towards `direction`.
      const [x1, y1, x2, y2] = { up: [0, 1, 0, 0], down: [0, 0, 0, 1], left: [1, 0, 0, 0], right: [0, 0, 1, 0] }[layer.direction];
      return svg(
        w,
        h,
        `<defs><linearGradient id="g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${layer.fill}" stop-opacity="1"/><stop offset="0.55" stop-color="${layer.fill}" stop-opacity="0.75"/><stop offset="1" stop-color="${layer.fill}" stop-opacity="0"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>`
      );
    }
  }
}

// 24×24 line icons, drawn with a stroke in the layer's colour.
const ICON_PATHS: Record<Icon["icon"], string> = {
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6",
  globe: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z",
  location: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0zM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  whatsapp: "M3 21l1.7-4.9A9 9 0 1 1 8 19.6L3 21zM9 8.5c0 3.6 2.9 6.5 6.5 6.5l1.5-1.5-2-1-1 1a4.5 4.5 0 0 1-2.5-2.5l1-1-1-2L9 8.5z",
  check: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM7.5 12.5l3 3 6-6.5",
  star: "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z",
  leaf: "M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10zM2 21c0-3 1.9-5.4 5.2-6.1",
  sparkle: "M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
  arrow: "M5 12h14M13 6l6 6-6 6",
};

export function iconSvg(layer: Icon, w: number, h: number) {
  const s = Math.min(w, h);
  return svg(w, h, `<g transform="translate(${(w - s) / 2} ${(h - s) / 2}) scale(${s / 24})"><path d="${ICON_PATHS[layer.icon]}" fill="none" stroke="${layer.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>`);
}

/** Decorative patterns, drawn inside the layer's box and kept to its edges. */
export function decorationSvg(layer: Decoration, w: number, h: number) {
  const c = layer.color;
  const m = Math.min(w, h);
  const t = Math.max(1.5, m * 0.004); // line weight
  const k = m * 0.14; // ornament size
  const corners = (draw: (x: number, y: number, sx: number, sy: number) => string) =>
    [draw(0, 0, 1, 1), draw(w, 0, -1, 1), draw(0, h, 1, -1), draw(w, h, -1, -1)].join("");
  switch (layer.pattern) {
    case "frame":
      return svg(w, h, `<rect x="${t}" y="${t}" width="${w - 2 * t}" height="${h - 2 * t}" fill="none" stroke="${c}" stroke-width="${t}"/><rect x="${t * 4}" y="${t * 4}" width="${w - 8 * t}" height="${h - 8 * t}" fill="none" stroke="${c}" stroke-width="${t * 0.6}" stroke-opacity="0.7"/>`);
    case "corners":
      return svg(w, h, corners((x, y, sx, sy) => `<path d="M${x} ${y + sy * k}V${y}H${x + sx * k}" fill="none" stroke="${c}" stroke-width="${t * 1.6}"/><path d="M${x + sx * t * 4} ${y + sy * k * 0.6}V${y + sy * t * 4}H${x + sx * k * 0.6}" fill="none" stroke="${c}" stroke-width="${t * 0.8}"/>`));
    case "dots": {
      const r = m * 0.006;
      const gap = m * 0.03;
      const dots = (x: number, y: number, sx: number, sy: number) => Array.from({ length: 16 }, (_, i) => `<circle cx="${x + sx * (r + (i % 4) * gap)}" cy="${y + sy * (r + Math.floor(i / 4) * gap)}" r="${r}" fill="${c}" fill-opacity="${1 - (i % 4 + Math.floor(i / 4)) * 0.12}"/>`).join("");
      return svg(w, h, corners(dots));
    }
    case "rangoli_corners": {
      // A quarter rangoli in each corner: petals on two rings and a centre dot.
      const petals = (x: number, y: number, sx: number, sy: number) => {
        const cx = x + sx * k * 0.55;
        const cy = y + sy * k * 0.55;
        const ring = (r: number, n: number, size: number, op: number) =>
          Array.from({ length: n }, (_, i) => {
            const a = (i / n) * Math.PI * 2;
            return `<ellipse cx="${cx + Math.cos(a) * r}" cy="${cy + Math.sin(a) * r}" rx="${size}" ry="${size * 0.45}" transform="rotate(${(a * 180) / Math.PI} ${cx + Math.cos(a) * r} ${cy + Math.sin(a) * r})" fill="${c}" fill-opacity="${op}"/>`;
          }).join("");
        return ring(k * 0.42, 12, k * 0.12, 0.9) + ring(k * 0.22, 8, k * 0.08, 0.7) + `<circle cx="${cx}" cy="${cy}" r="${k * 0.07}" fill="${c}"/>`;
      };
      return svg(w, h, corners(petals));
    }
    case "diya_row": {
      const n = 7;
      const size = Math.min(w / (n * 2), h * 0.08);
      const y = h - size * 1.2;
      const diya = (x: number) =>
        `<path d="M${x - size} ${y} Q${x} ${y + size * 0.9} ${x + size} ${y} Z" fill="${c}"/><path d="M${x} ${y - size * 0.15} C${x - size * 0.25} ${y - size * 0.6} ${x} ${y - size} ${x} ${y - size * 1.1} C${x} ${y - size} ${x + size * 0.25} ${y - size * 0.6} ${x} ${y - size * 0.15}Z" fill="#ffb300"/>`;
      return svg(w, h, Array.from({ length: n }, (_, i) => diya((w / n) * (i + 0.5))).join(""));
    }
    case "leaf_corners": {
      const leaf = (x: number, y: number, sx: number, sy: number) =>
        [0, 1, 2].map((i) => {
          const len = k * (0.9 - i * 0.2);
          const a = (i - 1) * 28 + (sx > 0 ? (sy > 0 ? 45 : -45) : sy > 0 ? 135 : 225);
          return `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M0 0 C${len * 0.3} ${-len * 0.25} ${len * 0.75} ${-len * 0.22} ${len} 0 C${len * 0.75} ${len * 0.22} ${len * 0.3} ${len * 0.25} 0 0Z" fill="${c}" fill-opacity="${0.85 - i * 0.2}"/></g>`;
        }).join("");
      return svg(w, h, corners(leaf));
    }
  }
}
