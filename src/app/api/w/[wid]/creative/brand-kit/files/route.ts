import { addAssetInput, addBrandAsset } from "@/server/creative/brand-kit";
import { guardWorkspace } from "@/server/guard";

export const POST = guardWorkspace({ body: addAssetInput, limit: { name: "brand-kit", max: 120, seconds: 3600 } }, ({ workspace, body }) => addBrandAsset(workspace, body));
