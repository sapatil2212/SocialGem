import { dataFor } from "@/server/data";
import { guardWorkspace } from "@/server/guard";
import { mediaFolders, UNFILED } from "@/server/media-folders";
import { createMedia } from "@/server/schemas";

/** `folder` is a folder name, "__unfiled" for files in no folder, or empty for everything. */
export const GET = guardWorkspace({}, async ({ workspace, query }) => {
  const [assets, summary] = await Promise.all([dataFor(workspace.id).media.list(), mediaFolders(workspace.id).list()]);
  const folder = query.get("folder") || "";
  const type = query.get("type") || "all";
  const search = (query.get("search") || "").trim().toLowerCase().slice(0, 100);
  const inFolder = (name: string) =>
    !folder || folder === UNFILED || (folder === "__unfiled" ? name.toLowerCase() === UNFILED.toLowerCase() : name.toLowerCase() === folder.toLowerCase());
  const filtered = assets.filter(
    (a) => inFolder(a.folder) && (type === "all" || a.type === type) && (!search || a.name.toLowerCase().includes(search) || a.tags.toLowerCase().includes(search))
  );
  return { assets: filtered, ...summary, filteredCount: filtered.length };
});

export const POST = guardWorkspace({ body: createMedia, limit: { name: "media-create", max: 200, seconds: 3600 } }, async ({ workspace, body }) => ({
  success: true,
  asset: await dataFor(workspace.id).media.create(body),
}));
