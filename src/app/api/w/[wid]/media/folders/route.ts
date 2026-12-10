import { guardWorkspace } from "@/server/guard";
import { mediaFolders } from "@/server/media-folders";
import { createFolder, deleteFolder, renameFolder } from "@/server/schemas";

// Folders are named in the body, not the path: names have spaces and symbols.
export const GET = guardWorkspace({}, async ({ workspace }) => mediaFolders(workspace.id).list());

export const POST = guardWorkspace({ body: createFolder, limit: { name: "media-folder", max: 120, seconds: 3600 } }, async ({ workspace, body }) => ({
  success: true,
  folder: await mediaFolders(workspace.id).create(body.name),
}));

export const PATCH = guardWorkspace({ body: renameFolder, limit: { name: "media-folder", max: 120, seconds: 3600 } }, async ({ workspace, body }) => ({
  success: true,
  ...(await mediaFolders(workspace.id).rename(body.name, body.newName)),
}));

export const DELETE = guardWorkspace({ body: deleteFolder, limit: { name: "media-folder", max: 120, seconds: 3600 } }, async ({ workspace, body }) => ({
  success: true,
  ...(await mediaFolders(workspace.id).remove(body.name, body.files)),
}));
