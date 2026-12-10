import { deleteProject, getProject } from "@/server/creative/pipeline";
import { guardWorkspace } from "@/server/guard";

export const GET = guardWorkspace({}, ({ workspace, params }) => getProject(workspace, params.id));

export const DELETE = guardWorkspace({ limit: { name: "creative-delete", max: 120, seconds: 3600 } }, ({ workspace, params }) => deleteProject(workspace.id, params.id));
