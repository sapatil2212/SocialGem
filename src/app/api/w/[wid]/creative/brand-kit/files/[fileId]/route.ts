import { removeBrandAsset } from "@/server/creative/brand-kit";
import { guardWorkspace } from "@/server/guard";

export const DELETE = guardWorkspace({ limit: { name: "brand-kit", max: 120, seconds: 3600 } }, ({ workspace, params }) => removeBrandAsset(workspace, params.fileId));
