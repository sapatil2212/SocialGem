import { guardWorkspace } from "@/server/guard";
import { mediaFolders } from "@/server/media-folders";
import { moveMedia } from "@/server/schemas";

export const POST = guardWorkspace({ body: moveMedia, limit: { name: "media-move", max: 300, seconds: 3600 } }, async ({ workspace, body }) => ({
  success: true,
  ...(await mediaFolders(workspace.id).move(body.ids, body.folder)),
}));
