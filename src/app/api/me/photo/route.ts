import { guard, HttpError } from "@/server/guard";
import { removePhoto, setPhoto } from "@/server/profile";

// The signed-in person's profile photo. The guard has checked sign-in and that the request came from our site.
export const POST = guard({ limit: { name: "me-photo", max: 20, seconds: 3600 } }, async ({ user, request }) => {
  if (Number(request.headers.get("content-length") || 0) > 6 * 1024 * 1024) throw new HttpError(413, "TOO_LARGE", "Photos can be up to 5 MB.");
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) throw new HttpError(400, "INVALID", "Choose a photo to upload.");
  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    throw new HttpError(400, "INVALID", "The upload could not be read. Please try again.");
  }
  if (!(file instanceof File)) throw new HttpError(400, "INVALID", "Choose a photo to upload.");
  return setPhoto(user.id, file, request.headers.get("origin"));
});

export const DELETE = guard({ limit: { name: "me-photo", max: 20, seconds: 3600 } }, ({ user }) => removePhoto(user.id));
