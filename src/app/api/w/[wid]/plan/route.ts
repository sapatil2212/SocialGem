import { guardWorkspace } from "@/server/guard";
import { workspacePlan } from "@/server/plan";

/** The plan this workspace is on and how much of it is used, so the dashboard can show its limits. */
export const GET = guardWorkspace({}, ({ user, workspace }) => workspacePlan(workspace.id, user.id));
