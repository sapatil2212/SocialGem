import { after } from "next/server";
import { startTurn, turnInput } from "@/server/creative/chat/turn";
import { guardWorkspace } from "@/server/guard";

// One message in the /design chat. The picture is made in the background; the page polls the design.
export const POST = guardWorkspace({ body: turnInput, limit: { name: "creative-chat", max: 120, seconds: 86400 } }, async ({ user, workspace, body }) => {
  const { project, job, run } = await startTurn(workspace, user.id, body);
  if (run) after(run);
  return { project, job };
});
