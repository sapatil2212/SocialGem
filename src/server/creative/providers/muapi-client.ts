import { ProviderError } from "./types";

// MuAPI's asynchronous workflow, as its API spec describes it:
//   upload_file → POST /api/v1/<model> → GET /api/v1/predictions/<id>/result until done → download.
// A job that was accepted is never sent again: it has already been charged for.

const base = () => (process.env.MUAPI_BASE_URL || "https://api.muapi.ai").replace(/\/$/, "");
const key = () => process.env.MUAPI_API_KEY || process.env.MUAPIAPP_API_KEY || "";
export const POLL = { everyMs: 2000, forMs: 180_000 };
const MAX_DOWNLOAD = 30 * 1024 * 1024;

function failure(status: number, reason: string): ProviderError {
  // Reasons are logged without the key, which is only ever in a header.
  console.error("[muapi-image]", status, reason.replace(/\s+/g, " ").slice(0, 200));
  if (status === 401 || status === 403) return new ProviderError(503, "AI_KEY", "The MuAPI key was not accepted.", false);
  if (status === 402 || /insufficient|balance|credits/i.test(reason)) return new ProviderError(503, "AI_CREDITS", "The MuAPI account is out of credits. Top it up at muapi.ai.", false);
  if (status === 429) return new ProviderError(503, "AI_BUSY", "MuAPI is busy. Please try again in a minute.", true);
  return new ProviderError(502, "IMAGE_PROVIDER", status >= 500 ? "MuAPI is not available right now." : "MuAPI could not accept that request.", status >= 500);
}

async function request(path: string, init: RequestInit, timeoutMs = 30_000) {
  let response: Response;
  try {
    response = await fetch(`${base()}${path}`, { ...init, headers: { "x-api-key": key(), ...(init.headers ?? {}) }, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ProviderError(502, "IMAGE_PROVIDER", "MuAPI did not respond.", true);
  }
  const text = await response.text().catch(() => "");
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {}
  return { response, body, text };
}

/** Puts a reference picture on MuAPI's storage so its models can read it. Returns the https address. */
export async function uploadReference(bytes: Buffer, mimeType: string) {
  const form = new FormData();
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  form.append("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), `reference.${ext}`);
  const { response, body, text } = await request("/api/v1/upload_file", { method: "POST", body: form }, 60_000);
  if (!response.ok) throw failure(response.status, text);
  const url = typeof body.url === "string" ? body.url : "";
  if (!url.startsWith("https://")) throw new ProviderError(502, "IMAGE_PROVIDER", "MuAPI did not accept the reference picture.", true);
  return url;
}

export type Finished = { bytes: Buffer; requestId: string; costUsd: number | null };

/** Runs one model job to the end and returns the first picture it made. */
export async function runModel(modelId: string, payload: Record<string, unknown>): Promise<Finished> {
  const sent = await request(`/api/v1/${modelId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!sent.response.ok) throw failure(sent.response.status, sent.text);
  const requestId = String(sent.body.request_id ?? sent.body.id ?? "");
  if (!requestId) throw new ProviderError(502, "IMAGE_PROVIDER", "MuAPI did not start the job.", true);
  const cost = (sent.body.cost as { amount_usd?: unknown } | undefined)?.amount_usd;
  const costUsd = typeof cost === "number" ? cost : null;

  // From here the job exists and is charged: failures are final, and carry what was charged.
  const final = (code: string, message: string, status = 502) => Object.assign(new ProviderError(status, code, message, false), { charged: costUsd ?? 0, requestId });
  const deadline = Date.now() + POLL.forMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL.everyMs));
    const poll = await request(`/api/v1/predictions/${encodeURIComponent(requestId)}/result`, { method: "GET" }).catch(() => null);
    if (!poll) continue;
    // A failed job can come back as an error status with the reason inside `detail`.
    const detail = (poll.body.detail ?? {}) as { status?: string; error?: unknown };
    const status = String(poll.body.status ?? detail.status ?? "").toLowerCase();
    if (status === "failed" || status === "cancelled" || status === "error") throw final("IMAGE_REFUSED", "MuAPI could not make that picture. Try describing it differently.", 422);
    if (status !== "completed" && status !== "succeeded") continue;
    const outputs = poll.body.outputs ?? poll.body.output;
    const url = Array.isArray(outputs) ? outputs[0] : outputs;
    if (typeof url !== "string" || !url.startsWith("https://")) throw final("IMAGE_SHAPE", "MuAPI finished but sent no picture.");
    return { bytes: await download(url, final), requestId, costUsd };
  }
  throw final("AI_TIMEOUT", "MuAPI took too long to make the picture.", 504);
}

async function download(url: string, final: (code: string, message: string) => Error) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (response?.ok) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_DOWNLOAD) throw final("IMAGE_SHAPE", "MuAPI sent a file we could not use.");
      return bytes;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL.everyMs));
  }
  throw final("IMAGE_DOWNLOAD", "The picture was made but could not be downloaded.");
}
