import { showAccount, syncAccounts } from "@/server/accounts";
import { dataFor } from "@/server/data";
import { guardWorkspace, notFound } from "@/server/guard";
import { requireChannelRoom } from "@/server/plan";

// Turns a disconnected channel back on, then checks it with the social service straight away.
export const POST = guardWorkspace({ limit: { name: "account-edit", max: 60, seconds: 3600 }, roles: ["OWNER", "ADMIN"] }, async ({ workspace, params }) => {
  await requireChannelRoom(workspace.id, { id: params.id });
  // Changes nothing when it is already on (another tab did it); an unknown id is caught below.
  await dataFor(workspace.id).accounts.enable(params.id);
  const fresh = await syncAccounts(workspace, 0);
  const account = fresh.find((a) => a.id === params.id);
  if (!account) throw notFound();
  return showAccount(account);
});
