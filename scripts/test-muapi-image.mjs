/**
 * Smoke-test for MuAPI image generation (flux-schnell = fast tier).
 * Run:  node scripts/test-muapi-image.mjs
 *
 * Does NOT write to the database or storage.
 * On success it saves the image to scripts/test-output.jpg.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// ---- Load .env manually ----
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
function loadEnv(file) {
  try {
    for (const line of readFileSync(join(root, file), "utf8").split("\n")) {
      const m = /^([A-Z_][A-Z0-9_]*)="?([^"]*)"?\s*$/.exec(line.trim());
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {}
}
loadEnv(".env.local");
loadEnv(".env");

const BASE = (process.env.MUAPI_BASE_URL || "https://api.muapi.ai").replace(/\/$/, "");
const KEY  = process.env.MUAPI_API_KEY || process.env.MUAPIAPP_API_KEY || "";

if (!KEY) { console.error("❌  No MUAPI_API_KEY / MUAPIAPP_API_KEY in .env"); process.exit(1); }

const headers = { "x-api-key": KEY, "Content-Type": "application/json" };
const PROMPT  = "A cheerful small coffee shop in morning light, warm tones, portrait 4:5";
// flux-schnell = fast tier; swap for flux-dev-image for balanced quality
const ENDPOINT = "/api/v1/flux-schnell-image";

async function call(path, init = {}) {
  const res = await fetch(BASE + path, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 400) }; }
  if (!res.ok) {
    // A failed job comes back as HTTP 400 with detail.status = "failed" — surface that specially
    if (res.status === 400 && json?.detail?.status === "failed") return { status: "failed", error: json.detail.error || "Job failed" };
    console.error(`❌  ${init.method || "GET"} ${path}  →  ${res.status}`, JSON.stringify(json).slice(0, 300));
    return null;
  }
  return json;
}

console.log("🔑  Key  :", KEY.slice(0, 8) + "...");
console.log("🌐  Base :", BASE);
console.log("📝  Prompt:", PROMPT);
console.log("📡  Endpoint:", ENDPOINT);
console.log();

// ---- Step 1: submit ----
console.log(`▶  POST ${ENDPOINT}`);
// 1024×1280 = 4:5 portrait; both multiples of 64 as required by flux models
const job = await call(ENDPOINT, {
  method: "POST",
  body: JSON.stringify({ prompt: PROMPT, width: 1024, height: 1280, num_images: 1 }),
});
if (!job) { process.exit(1); }
console.log("   Raw response:", JSON.stringify(job).slice(0, 300));

const id = job.request_id || job.id;
if (!id) { console.error("❌  No request_id/id in response. Keys:", Object.keys(job).join(", ")); process.exit(1); }
console.log("   Job ID:", id);
console.log();

// ---- Step 2: poll ----
let result = null;
for (let i = 0; i < 60; i++) {
  await new Promise(r => setTimeout(r, 2000));
  process.stdout.write(`   Poll ${String(i + 1).padStart(2)} …`);
  const r = await call(`/api/v1/predictions/${encodeURIComponent(id)}/result`);
  if (!r) { console.log(); continue; }
  const status = String(r.status || "").toLowerCase();
  console.log(`  status=${status}`);
  if (status === "failed" || status === "cancelled" || status === "error") {
    console.error("❌  Job failed:", JSON.stringify(r).slice(0, 400));
    process.exit(1);
  }
  if (status === "completed" || status === "succeeded") { result = r; break; }
}
if (!result) { console.error("❌  Timed out waiting for image"); process.exit(1); }

console.log();
console.log("✅  Completed. Result keys:", Object.keys(result).join(", "));
console.log("   Full result:", JSON.stringify(result).slice(0, 600));
console.log();

// ---- Step 3: extract image ----
// MuAPI image endpoints return URLs, not base64
function extractUrl(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8) return null;
  // Array of URL strings
  if (Array.isArray(value)) {
    for (const v of value) {
      if (typeof v === "string" && v.startsWith("http")) return v;
      const found = extractUrl(v, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const o = value;
  for (const k of ["url", "image_url", "output_url", "result_url", "file_url"]) {
    if (typeof o[k] === "string" && o[k].startsWith("http")) return o[k];
  }
  for (const v of Object.values(o)) {
    const found = extractUrl(v, depth + 1);
    if (found) return found;
  }
  return null;
}

// Also check top-level output / outputs
const outputField = result.output ?? (Array.isArray(result.outputs) ? result.outputs : null);
const imageUrl = extractUrl(outputField ?? result);

if (!imageUrl) {
  console.error("❌  Could not find an image URL in result:");
  console.error(JSON.stringify(result).slice(0, 800));
  process.exit(1);
}

console.log("🖼   Image URL:", imageUrl);
console.log("   Fetching image...");
const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(30_000) });
if (!imgRes.ok) { console.error("❌  Could not fetch image:", imgRes.status); process.exit(1); }
const bytes = Buffer.from(await imgRes.arrayBuffer());
console.log(`   Size: ${Math.round(bytes.length / 1024)} KB`);

const outPath = join(root, "scripts", "test-output.jpg");
writeFileSync(outPath, bytes);
console.log(`\n✅  Image saved → ${outPath}`);
console.log("    Open it to confirm it looks correct.");
