import { brandKit, contactInput, saveContact } from "@/server/creative/brand-kit";
import { guardWorkspace } from "@/server/guard";

export const GET = guardWorkspace({}, ({ workspace }) => brandKit(workspace));

export const PUT = guardWorkspace({ body: contactInput, limit: { name: "brand-kit", max: 120, seconds: 3600 } }, ({ workspace, body }) => saveContact(workspace, body));
