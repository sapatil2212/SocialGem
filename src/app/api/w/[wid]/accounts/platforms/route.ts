import { guardWorkspace } from "@/server/guard";
import { platformStates } from "@/server/muapi";
import { allowedNetworks } from "@/server/plan";

export const GET = guardWorkspace({}, async ({ workspace }) => {
  const networks = await allowedNetworks(workspace.id);
  // "upgrade": it could be connected here, but not on this plan.
  return Object.fromEntries(Object.entries(platformStates()).map(([key, state]) => [key, state === "ready" && networks && !(networks as string[]).includes(key) ? "upgrade" : state]));
});
