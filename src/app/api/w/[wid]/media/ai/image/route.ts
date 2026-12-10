import { bulkImageInput, makeBulkImage } from "@/server/ai/bulk";
import { guardWorkspace } from "@/server/guard";

// One picture of a batch. Each is checked against the AI budget and saved into the library.
export const POST = guardWorkspace({ body: bulkImageInput, limit: { name: "media-ai-image", max: 200, seconds: 86400 } }, ({ user, workspace, body }) =>
  makeBulkImage(workspace, user.id, body)
);
