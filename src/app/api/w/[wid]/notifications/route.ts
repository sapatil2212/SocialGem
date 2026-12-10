import { z } from "zod";
import { guardWorkspace } from "@/server/guard";
import { listNotifications, markRead } from "@/server/notifications";

// Anyone in the workspace, viewers too, can read and clear their own notifications.
const ALL_ROLES = ["OWNER", "ADMIN", "EDITOR", "VIEWER"] as const;

export const GET = guardWorkspace({ limit: { name: "notifications", max: 240, seconds: 3600 } }, ({ user, workspace }) => listNotifications(user.id, workspace.id));

const body = z.object({ ids: z.array(z.string().min(1).max(40)).max(100).optional() });
export const POST = guardWorkspace({ body, roles: [...ALL_ROLES], limit: { name: "notifications-read", max: 240, seconds: 3600 } }, ({ user, workspace, body }) => markRead(user.id, workspace.id, body.ids));
