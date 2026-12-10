import type { BrandContext } from "../brand-context";
import { contrast } from "../color";
import { logoLayer, panel, type LogoCorner } from "../layouts";
import type { RenderReport } from "../render/compose";
import type { Content, DesignSpec, Layer, TextLayer } from "../schema";
import { allowedContact, type BrandExpect } from "./brand";
import { readability, type Pixels } from "./contrast";
import { inkRect, intersect, legibleSize, type Rect } from "./layout";
import type { Issue } from "./types";

// Fixes that change one layer at a time. Each returns true when it changed something; the
// design is then rendered and checked again. Nothing here makes a new picture.

export type FixEnv = { px: Pixels; report: RenderReport; content: Content; ctx: BrandContext; expect: BrandExpect };

const CONTENT_FIELD: Partial<Record<TextLayer["role"], "headline" | "subtitle" | "body" | "cta">> = { headline: "headline", subtitle: "subtitle", body: "body", cta: "cta" };
const solid = (spec: DesignSpec, except: string) => spec.layers.filter((l) => l.visible && l.id !== except && (l.type === "text" || l.type === "product" || l.type === "logo" || l.type === "image"));

function measuredInk(env: FixEnv, t: TextLayer) {
  return inkRect(t, env.report.texts.find((m) => m.id === t.id));
}
function rectOf(env: FixEnv, l: Layer): Rect {
  if (l.type === "text") return measuredInk(env, l);
  return env.report.images.find((i) => i.id === l.id)?.drawn ?? l;
}

/** Text that does not fit: allow it to shrink to the legible floor, else give it the free room below or above. */
function fitText(spec: DesignSpec, t: TextLayer, env: FixEnv) {
  const floor = Math.ceil(legibleSize(spec, t.role));
  if (t.minSize > floor) {
    t.minSize = floor;
    return true;
  }
  const S = spec.safeArea;
  const cols = solid(spec, t.id).map((l) => rectOf(env, l)).filter((r) => r.x < t.x + t.w && t.x < r.x + r.w);
  const below = Math.min(spec.height - S, ...cols.filter((r) => r.y >= t.y + t.h - 1).map((r) => r.y - S * 0.3));
  if (below - (t.y + t.h) > 4) {
    t.h = Math.floor(below - t.y);
    return true;
  }
  const above = Math.max(S, ...cols.filter((r) => r.y + r.h <= t.y + 1).map((r) => r.y + r.h + S * 0.3));
  if (t.y - above > 4) {
    t.h += Math.floor(t.y - above);
    t.y = Math.ceil(above);
    return true;
  }
  return false;
}

/** Words running into something: move them down if there is room, else make them smaller; pictures make room. */
function unOverlap(spec: DesignSpec, t: TextLayer, env: FixEnv) {
  const ink = measuredInk(env, t);
  const hits = solid(spec, t.id).map((l) => ({ l, r: rectOf(env, l) })).filter(({ r }) => intersect(ink, r));
  if (!hits.length) return false;
  const gap = Math.round(spec.safeArea * 0.3);
  const pic = hits.find(({ l }) => l.type === "product" || l.type === "image");
  if (pic && pic.l.type !== "text") {
    const p = pic.l;
    // The picture gives way: it ends above the words, or starts below them.
    if (pic.r.y + pic.r.h / 2 < ink.y + ink.h / 2) p.h = Math.max(spec.height * 0.15, ink.y - gap - p.y);
    else {
      const bottom = p.y + p.h;
      p.y = ink.y + ink.h + gap;
      p.h = Math.max(spec.height * 0.15, bottom - p.y);
    }
    return true;
  }
  const lowest = Math.max(...hits.map(({ r }) => r.y + r.h));
  const dy = lowest + gap - ink.y;
  if (dy > 0 && t.y + t.h + dy <= spec.height - spec.safeArea) {
    t.y += dy;
    return true;
  }
  if (t.size > legibleSize(spec, t.role) * 1.15) {
    t.size = Math.round(t.size * 0.85);
    t.minSize = Math.min(t.minSize, t.size);
    return true;
  }
  return false;
}

/** Keeps a layer inside the safe area (text by its real words, pictures by their box). */
function intoSafeArea(spec: DesignSpec, l: Layer, env: FixEnv) {
  const S = spec.safeArea;
  const r = rectOf(env, l);
  const dx = r.x < S ? S - r.x : r.x + r.w > spec.width - S ? spec.width - S - (r.x + r.w) : 0;
  const dy = r.y < S ? S - r.y : r.y + r.h > spec.height - S ? spec.height - S - (r.y + r.h) : 0;
  if (!dx && !dy) return false;
  l.x = Math.round(l.x + dx);
  l.y = Math.round(l.y + dy);
  return true;
}

/** Hard-to-read text: a readable colour from the palette if one works, else a panel behind the words. */
function readable(spec: DesignSpec, t: TextLayer, env: FixEnv) {
  const measured = env.report.texts.find((m) => m.id === t.id);
  const tries = [spec.palette.text, spec.palette.surface, spec.palette.background, "#ffffff", "#111111"].filter((c) => c !== t.color);
  for (const color of tries) {
    const { ratio, need } = readability(spec, t, env.px, measured, color);
    if (ratio >= need) {
      t.color = color;
      return true;
    }
  }
  const id = `panel_${t.id}`;
  const existing = spec.layers.find((l) => l.id === id);
  if (existing) {
    if (existing.opacity >= 0.96) return false;
    existing.opacity = 0.96;
    return true;
  }
  const ink = measuredInk(env, t);
  const pad = Math.round((measured?.size ?? t.size) * 0.4);
  const fill = [spec.palette.background, spec.palette.surface, "#000000", "#ffffff"].sort((a, b) => contrast(t.color, b) - contrast(t.color, a))[0];
  const rect = { x: Math.max(0, ink.x - pad), y: Math.max(0, ink.y - pad), w: 0, h: 0 };
  rect.w = Math.min(spec.width - rect.x, ink.w + 2 * pad);
  rect.h = Math.min(spec.height - rect.y, ink.h + 2 * pad);
  spec.layers.push({ ...panel(rect, fill, Math.round(pad * 0.8), 0.86), id, name: "Readability panel", z: t.z - 1 });
  return true;
}

function addLogo(spec: DesignSpec, env: FixEnv) {
  if (!env.expect.logo) return false;
  const texts = spec.layers.filter((l): l is TextLayer => l.type === "text" && l.visible).map((t) => measuredInk(env, t));
  const corners: LogoCorner[] = ["top_left", "top_right", "bottom_right", "bottom_center", "top_center"];
  for (const corner of corners) {
    const logo = logoLayer(env.expect.logo, corner, spec.width, spec.height, spec.safeArea);
    if (!texts.some((r) => intersect(r, logo))) {
      spec.layers = spec.layers.filter((l) => l.type !== "logo");
      spec.layers.push(logo);
      return true;
    }
  }
  return false;
}

function enlargeLogo(spec: DesignSpec, l: Layer) {
  if (l.type !== "logo") return false;
  const k = (spec.width * 0.14) / l.w;
  if (k <= 1) return false;
  const right = l.x + l.w / 2 > spec.width / 2;
  const bottom = l.y + l.h / 2 > spec.height / 2;
  const w = Math.round(l.w * k);
  const h = Math.round(l.h * k);
  l.x = right ? l.x + l.w - w : l.x;
  l.y = bottom ? l.y + l.h - h : l.y;
  l.w = w;
  l.h = h;
  return true;
}

/**
 * Applies the layer fixes for these issues to a copy of the spec. Returns the new spec and the
 * issues it acted on. Only fixes marked "layer" are attempted.
 */
export function applyLayerFixes(spec: DesignSpec, issues: Issue[], env: FixEnv) {
  const next: DesignSpec = structuredClone(spec);
  const acted: Issue[] = [];
  const done = new Set<string>();
  for (const issue of issues) {
    if (issue.fix !== "layer") continue;
    const key = `${issue.check}:${issue.layerId}`;
    if (done.has(key)) continue;
    done.add(key);
    const layer = issue.layerId ? next.layers.find((l) => l.id === issue.layerId) : undefined;
    const text = layer?.type === "text" ? layer : undefined;
    let changed = false;
    switch (issue.check) {
      case "text_fit":
        changed = Boolean(text && fitText(next, text, env));
        break;
      case "text_overlap":
        changed = Boolean(text && unOverlap(next, text, env));
        break;
      case "outside_canvas":
      case "outside_safe_area":
        changed = Boolean(layer && intoSafeArea(next, layer, env));
        break;
      case "contrast":
        changed = Boolean(text && readable(next, text, env));
        break;
      case "missing_logo":
        changed = addLogo(next, env);
        break;
      case "logo_too_small":
        changed = Boolean(layer && enlargeLogo(next, layer));
        break;
      case "logo_altered":
      case "product_altered":
        if (layer && (layer.type === "logo" || layer.type === "product")) {
          Object.assign(layer, { opacity: 1, rotation: 0, crop: null });
          changed = true;
        }
        break;
      case "invented_contact":
        if (text) {
          const allowed = allowedContact(env.ctx);
          if (allowed) text.text = allowed;
          else text.visible = false;
          changed = true;
        }
        break;
      case "text_mismatch": {
        const field = text ? CONTENT_FIELD[text.role] : undefined;
        if (text && field && env.content[field]) {
          text.text = env.content[field];
          changed = true;
        }
        break;
      }
    }
    if (changed) acted.push(issue);
  }
  next.layers.sort((a, b) => a.z - b.z);
  return { spec: next, acted };
}
