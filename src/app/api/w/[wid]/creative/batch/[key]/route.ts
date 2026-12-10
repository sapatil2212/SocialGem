import { getBatch } from "@/server/creative/chat/batch";
import { guardWorkspace } from "@/server/guard";

export const GET = guardWorkspace({}, ({ workspace, params }) => getBatch(workspace.id, params.key));
