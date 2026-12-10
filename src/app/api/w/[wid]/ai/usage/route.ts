import { aiUsageSummary } from "@/server/ai/usage";
import { guardWorkspace } from "@/server/guard";

/** This workspace's AI use this month, for the meter at the bottom of the sidebar. */
export const GET = guardWorkspace({}, ({ workspace }) => aiUsageSummary(workspace.id));
