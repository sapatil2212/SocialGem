import { after } from "next/server";
import { batchInput, startBatch } from "@/server/creative/chat/batch";
import { guardWorkspace } from "@/server/guard";

// Several designs from one request. They are made in the background, a few at a time.
export const POST = guardWorkspace({ body: batchInput, limit: { name: "creative-batch", max: 20, seconds: 86400 } }, async ({ user, workspace, body }) => {
  const { batchKey, run } = await startBatch(workspace, user.id, body);
  if (run) after(run);
  return { batchKey };
});
