/**
 * Checks what the image providers really support, for the creative engine's provider config
 * (src/server/creative/providers/config.ts). Makes a few paid calls (about $0.25 in all).
 *
 * Run:  node scripts/creative-probe.mjs [output-folder]
 * Writes no database rows. Saves each picture to the output folder (default: scripts/probe-output).
 * Prints sizes and statuses only, never keys.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sharp = createRequire(join(root, "package.json"))("sharp");
for (const file of [".env.local", ".env"]) {
  try {
    for (const line of readFileSync(join(root, file), "utf8").split("\n")) {
      const m = /^([A-Z_][A-Z0-9_]*)="?([^"]*)"?\s*$/.exec(line.trim());
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {}
}
const out = process.argv[2] || join(root, "scripts", "probe-output");
mkdirSync(out, { recursive: true });

const GEMINI_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GEMINI_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-2.1";
const MUAPI_KEY = process.env.MUAPI_API_KEY || process.env.MUAPIAPP_API_KEY || "";
const MUAPI = (process.env.MUAPI_BASE_URL || "https://api.muapi.ai").replace(/\/$/, "");

const BACKGROUND = "Photograph of a dark slate surface with fresh green tulsi and neem leaves at the edges, soft window light from the left, shallow depth of field, calm empty space in the centre. No text, letters, logos, products or packaging.";

function findImage(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 12) return null;
  if (typeof value.data === "string" && value.data.length > 100 && (value.type === "image" || /^image\//.test(String(value.mime_type ?? value.mimeType ?? "")))) return value.data;
  for (const child of Object.values(value)) {
    const found = findImage(child, depth + 1);
    if (found) return found;
  }
  return null;
}

async function gemini(name, input, aspect_ratio, image_size) {
  const started = Date.now();
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "x-goog-api-key": GEMINI_KEY, "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
    body: JSON.stringify({ model: GEMINI_MODEL, input, response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio, image_size } }),
    signal: AbortSignal.timeout(150_000),
  }).catch((e) => ({ ok: false, status: e.name }));
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  if (!res.ok) {
    const body = res.text ? (await res.text()).replace(/\s+/g, " ").slice(0, 300) : "";
    console.log(`gemini ${name}: HTTP ${res.status} in ${secs}s ${body}`);
    return null;
  }
  const data = findImage(await res.json());
  if (!data) return console.log(`gemini ${name}: no image in reply (${secs}s)`), null;
  const buf = Buffer.from(data, "base64");
  const meta = await sharp(buf).metadata();
  writeFileSync(join(out, `gemini-${name}.jpg`), buf);
  console.log(`gemini ${name}: ${meta.width}x${meta.height} ${meta.format} in ${secs}s`);
  return buf;
}

async function muapi(name, width, height) {
  const headers = { "x-api-key": MUAPI_KEY, "Content-Type": "application/json" };
  const started = Date.now();
  const start = await fetch(`${MUAPI}/api/v1/flux-schnell-image`, { method: "POST", headers, body: JSON.stringify({ prompt: BACKGROUND, width, height, num_images: 1 }) });
  if (!start.ok) return console.log(`muapi ${name}: HTTP ${start.status} ${(await start.text()).slice(0, 200)}`);
  const job = await start.json();
  const id = job.request_id || job.id;
  for (let i = 0; i < 45; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const r = await fetch(`${MUAPI}/api/v1/predictions/${encodeURIComponent(id)}/result`, { headers });
    const result = await r.json().catch(() => ({}));
    const status = String(result.status || result.detail?.status || "").toLowerCase();
    if (status === "failed" || status === "error") return console.log(`muapi ${name}: failed ${JSON.stringify(result).slice(0, 200)}`);
    if (status !== "completed" && status !== "succeeded") continue;
    const url = Array.isArray(result.outputs) ? result.outputs[0] : result.output;
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    const meta = await sharp(buf).metadata();
    writeFileSync(join(out, `muapi-${name}.jpg`), buf);
    return console.log(`muapi ${name}: asked ${width}x${height}, got ${meta.width}x${meta.height} ${meta.format} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
  console.log(`muapi ${name}: timed out`);
}

if (GEMINI_KEY) {
  const story = await gemini("9x16-1K", BACKGROUND, "9:16", "1K");
  await gemini("16x9-1K", BACKGROUND, "16:9", "1K");
  await gemini("1x1-2K", BACKGROUND, "1:1", "2K");
  await gemini("bad-ratio", BACKGROUND, "7:3", "1K");
  if (story) {
    await gemini("edit-warmer", [
      { type: "text", text: "Edit the attached photograph: make the light warmer, golden hour. Keep the composition, the leaves and the empty centre exactly as they are. No text." },
      { type: "image", mime_type: "image/jpeg", data: story.toString("base64") },
    ], "9:16", "1K");
  }
} else console.log("gemini: no GEMINI_API_KEY, skipped");

if (MUAPI_KEY) {
  await muapi("story", 768, 1344);
  await muapi("landscape", 1344, 768);
} else console.log("muapi: no key, skipped");
