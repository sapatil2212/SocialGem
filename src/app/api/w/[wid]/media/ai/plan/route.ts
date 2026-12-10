import { bulkPlanInput, planBulk } from "@/server/ai/bulk";
import { guardWorkspace } from "@/server/guard";

// Plans a batch of different pictures (and captions, when channels are chosen) from one brief.
export const POST = guardWorkspace({ body: bulkPlanInput, limit: { name: "media-ai-plan", max: 60, seconds: 86400 } }, ({ user, workspace, body }) =>
  planBulk(workspace, user.id, body)
);
