import { z } from "zod";
import { moveInHistory } from "@/server/creative/pipeline";
import { guardWorkspace } from "@/server/guard";

const body = z.object({ to: z.union([z.enum(["undo", "redo"]), z.object({ revisionId: z.string().max(40) })]) });

// Undo, redo, or open a version (a variation or an earlier edit).
export const POST = guardWorkspace({ body, limit: { name: "creative-edit", max: 600, seconds: 3600 } }, ({ workspace, params, body }) => moveInHistory(workspace, params.id, body.to));
