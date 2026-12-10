import { after } from "next/server";
import { approveContent, approveInput } from "@/server/creative/pipeline";
import { guardWorkspace } from "@/server/guard";

// The words, approved (and maybe edited) by the person. Starts making the designs.
export const PUT = guardWorkspace({ body: approveInput, limit: { name: "creative-design", max: 60, seconds: 86400 } }, async ({ user, workspace, params, body }) => {
  const { job, run } = await approveContent(workspace, user.id, params.id, body.content);
  after(run);
  return { job };
});
