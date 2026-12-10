import { exportDesign, exportInput } from "@/server/creative/pipeline";
import { guardWorkspace } from "@/server/guard";

// Renders a version at full quality (1× or 2×, JPEG or PNG) into the media library.
export const POST = guardWorkspace({ body: exportInput, limit: { name: "creative-export", max: 120, seconds: 3600 } }, ({ workspace, params, body }) => exportDesign(workspace, params.id, body));
