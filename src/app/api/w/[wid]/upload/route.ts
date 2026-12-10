import { dataFor } from "@/server/data";
import { guardWorkspace, HttpError } from "@/server/guard";
import { folderName } from "@/server/schemas";
import { MAX_VIDEO, mediaBase, storeUpload } from "@/server/storage";

// Stored on our own disk (STORAGE_PATH) and served at /m/<random name>.
// The guard has checked sign-in, membership, role and that the request came from our own site.
// With a `folder` field the file is also added to the media library here. That works on a local
// http server too, because the file is our own: the https rule for outside links does not apply.
export const POST = guardWorkspace({ limit: { name: "upload", max: 200, seconds: 3600 } }, async ({ request, workspace }) => {
  // Refused before reading, when the browser says up front that it is too large.
  if (Number(request.headers.get("content-length") || 0) > MAX_VIDEO + 1024 * 1024) throw new HttpError(413, "TOO_LARGE", "Files can be up to 50 MB.");
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) throw new HttpError(400, "INVALID", "Choose a file to upload.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, "INVALID", "The upload could not be read. Please try again.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "INVALID", "Choose a file to upload.");
  const folderField = form.get("folder");
  const folder = typeof folderField === "string" && folderField.trim() ? folderName.safeParse(folderField) : null;
  if (folder && !folder.success) throw new HttpError(400, "INVALID", folder.error.issues[0]?.message ?? "That folder name is not allowed.");

  const stored = await storeUpload(file);
  const url = `${mediaBase(request.headers.get("origin"))}/${stored.name}`;
  let mediaId: string | null = null;
  if (folder?.success) {
    const nameField = form.get("name");
    const name = (typeof nameField === "string" && nameField.trim() ? nameField : file.name).trim().slice(0, 190) || "Upload";
    const tagsField = form.get("tags");
    const tags = typeof tagsField === "string" ? tagsField.split(",").map((t) => t.trim()).filter(Boolean).join(",").slice(0, 300) : "";
    const media = await dataFor(workspace.id).media.create({ name, url, type: stored.type, size: stored.size, width: stored.width, height: stored.height, folder: folder.data, tags, objectKey: stored.name, mimeType: stored.contentType });
    mediaId = media.id;
  }
  return { success: true, url, type: stored.type, size: stored.size, width: stored.width, height: stored.height, mediaId };
});
