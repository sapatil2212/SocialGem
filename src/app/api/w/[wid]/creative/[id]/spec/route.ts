import { editSpec, specInput } from "@/server/creative/pipeline";
import { guardWorkspace } from "@/server/guard";

// A change made by hand in the editor, saved as a new version.
export const PATCH = guardWorkspace({ body: specInput, limit: { name: "creative-edit", max: 600, seconds: 3600 } }, ({ user, workspace, params, body }) => editSpec(workspace, user.id, params.id, body));
