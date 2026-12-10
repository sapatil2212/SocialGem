import { NextResponse } from "next/server";
import { showAccount, syncAccounts } from "@/server/accounts";
import { dataFor } from "@/server/data";
import { guardWorkspace } from "@/server/guard";

// ?fresh=1 asks the social service again, at most every 10 seconds.
// ?all=1 also lists disconnected channels, for the Channels page; everything else only sees usable ones.
// Two headers for the Channels page: whether the statuses could be checked, and whether this person may change them.
export const GET = guardWorkspace({}, async ({ workspace, query }) => {
  let unchecked = false;
  const usable = await syncAccounts(workspace, query.get("fresh") ? 10 : 300, () => (unchecked = true));
  const accounts = (query.get("all") ? await dataFor(workspace.id).accounts.listAll() : usable).map(showAccount);
  return NextResponse.json(accounts, {
    headers: {
      "Cache-Control": "no-store",
      "X-Accounts-Unchecked": unchecked ? "1" : "0",
      "X-Accounts-Manage": ["OWNER", "ADMIN"].includes(workspace.role) ? "1" : "0",
    },
  });
});
