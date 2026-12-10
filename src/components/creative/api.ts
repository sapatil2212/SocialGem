import { inWorkspace } from "@/lib/workspace-client";
import type { Content, CreativeBrief, DesignSpec } from "@/server/creative/schema";
import type { QaReport } from "@/server/creative/qa/types";

// The Design studio's calls to /api/w/<workspace>/creative. Errors come back as plain sentences.

export type Job = { id: string; status: "RUNNING" | "DONE" | "FAILED"; step: string; error: string | null };
export type ProjectSummary = { id: string; title: string; format: string; width: number; height: number; status: string; coverUrl: string | null; updatedAt: string };
export type Revision = { id: string; number: number; parentId: string | null; source: string; instruction: string; renderUrl: string | null; qaStatus: QaReport["status"] | null; createdAt: string };
export type ProjectDetail = {
  mode: "chat" | "layers";
  messages: { role: "user" | "assistant"; text: string; revisionId?: string }[];
  project: { id: string; title: string; format: string; width: number; height: number; status: "briefing" | "question" | "content" | "designing" | "ready" | "failed" | "chat"; question: string | null; error: string | null; brief: CreativeBrief | null; content: Content | null; inputs: { request: string; format: string; language?: string; variations: number; assets: { mediaId: string; role: string; name: string }[] }; currentRevisionId: string | null };
  job: Job | null;
  revisions: Revision[];
  current: { id: string; number: number; parentId: string | null; spec: DesignSpec; qa: QaReport | null; renderUrl: string | null; content: Content } | null;
  assets: { id: string; role: string; preserve: boolean; url: string | null }[];
  allowedContact: string[];
};
export type BrandKit = {
  hasGuidelines: boolean; approved: boolean; name: string; colors: { name: string; hex: string; use: string }[];
  contact: { phone: string; whatsapp: string; email: string; website: string; address: string };
  files: { id: string; mediaId: string; kind: string; name: string; notes: string; url: string; width: number; height: number }[];
};

const OFFLINE = "We could not reach the server. Please try again.";

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(inWorkspace(`/creative${path}`), { method, ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || OFFLINE);
  return data as T;
}

/** Uploads a picture and adds it to the media library. Returns the library item. */
export async function uploadPicture(file: File, folder: string) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Use a PNG, JPG or WebP picture. A PNG with a clear background works best for logos and products.");
  const form = new FormData();
  form.append("file", file);
  // The upload route adds it to the library itself (works on a local http server too).
  form.append("folder", folder);
  form.append("name", file.name.slice(0, 180));
  const up = await fetch(inWorkspace("/upload"), { method: "POST", body: form }).catch(() => null);
  const stored = await up?.json().catch(() => ({}));
  if (!up?.ok || !stored?.url) throw new Error(stored?.error || "The upload failed.");
  if (!stored.mediaId) throw new Error("The picture could not be added to the library.");
  return { id: stored.mediaId as string, url: stored.url as string, name: file.name };
}

export const newKey = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2, 10)}`);
