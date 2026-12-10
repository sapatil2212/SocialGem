import { after } from "next/server";
import { listProjects, startInput, startProject } from "@/server/creative/pipeline";
import { claudeReady } from "@/server/ai/client";
import { imageReady } from "@/server/ai/images";
import { guardWorkspace } from "@/server/guard";

// The Design studio: the list of designs, and starting a new one (brief and words first).
export const GET = guardWorkspace({}, async ({ workspace }) => ({ ...(await listProjects(workspace.id)), ready: { writer: claudeReady(), images: imageReady() } }));

export const POST = guardWorkspace({ body: startInput, limit: { name: "creative-start", max: 60, seconds: 86400 } }, async ({ user, workspace, body }) => {
  const { project, job, run } = await startProject(workspace, user.id, body);
  if (run) after(run);
  return { project, job };
});
