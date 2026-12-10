import { bulkReady } from "@/server/ai/bulk";
import { guardWorkspace } from "@/server/guard";

/** Which AI the Media page's creator can use on this server. */
export const GET = guardWorkspace({}, async () => bulkReady());
