import { z } from "zod";
import { guard } from "@/server/guard";
import { deleteAccount, deletionSummary } from "@/server/profile";

const body = z.object({ confirm: z.string().max(20), password: z.string().max(128).optional() });

/** What would be deleted, for the confirm dialog. */
export const GET = guard({}, ({ user }) => deletionSummary(user.id));

export const POST = guard({ body, limit: { name: "me-delete", max: 5, seconds: 3600 } }, ({ user, body }) => deleteAccount(user.id, body));
