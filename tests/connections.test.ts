import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Channel connections, with an in-memory stand-in for the database and for every social service,
// so these run anywhere. The database tests cover the same flows against real MySQL.
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ socialAccount: [] as Row[], connectAttempt: [] as Row[], seq: 0 }));

vi.mock("@/lib/prisma", () => {
  const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : (a ?? null) === (b ?? null));
  const matches = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([key, want]) => {
      if (key === "OR") return (want as Row[]).some((w) => matches(row, w));
      if (want === null || typeof want !== "object" || want instanceof Date) return same(row[key], want);
      const w = want as { not?: unknown; in?: unknown[]; lt?: Date; gt?: Date };
      const value = row[key] as Date;
      if ("not" in w) return !same(value, w.not);
      if (w.in) return w.in.includes(value);
      if (w.lt) return value != null && value < w.lt;
      return value != null && value > w.gt!;
    });
  const clash = (rows: Row[], row: Row) => ["claimKey", "muapiAccountId"].some((k) => row[k] != null && rows.some((r) => r !== row && r[k] === row[k]));
  const refuse = () => Object.assign(new Error("Unique constraint"), { code: "P2002" });
  const table = (name: "socialAccount" | "connectAttempt") => {
    const find = (where: Row) => db[name].filter((r) => matches(r, where));
    return {
      findMany: async ({ where }: { where: Row }) => find(where).map((r) => ({ ...r })),
      findFirst: async ({ where, orderBy }: { where: Row; orderBy?: unknown }) => {
        const found = find(where);
        const row = orderBy ? found.at(-1) : found[0];
        return row ? { ...row } : null;
      },
      findUnique: async ({ where }: { where: Row }) => {
        const row = find(where)[0];
        // Every test user is a member of their own workspace.
        return row ? { ...row, workspace: { externalUserId: `ext-${row.workspaceId}`, archivedAt: null, members: [{ role: "OWNER" }] } } : null;
      },
      create: async ({ data }: { data: Row }) => {
        const row: Row = { id: `row${++db.seq}`, status: name === "connectAttempt" ? "PENDING" : "ACTIVE", createdAt: new Date(), updatedAt: new Date(0), ...data };
        if (name === "socialAccount" && clash(db[name], row)) throw refuse();
        db[name].push(row);
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const found = find(where);
        for (const row of found) {
          const next = { ...row, updatedAt: new Date(), ...data };
          if (name === "socialAccount" && clash(db[name].filter((r) => r !== row), next)) throw refuse();
          Object.assign(row, next);
        }
        return { count: found.length };
      },
      update: async ({ where, data }: { where: Row; data: Row }) => Object.assign(find(where)[0], data),
    };
  };
  const prisma = { socialAccount: table("socialAccount"), connectAttempt: table("connectAttempt") };
  return { prisma, default: prisma };
});

process.env.NEXTAUTH_URL = "http://localhost:3000";
process.env.NEXTAUTH_SECRET = "test-secret-that-is-long-enough";
process.env.TOKEN_KEY = "test-token-key-that-is-long-enough";
process.env.MUAPI_API_KEY = "fake-test-key";
process.env.MUAPI_BASE_URL = "http://127.0.0.1:9";
process.env.X_CLIENT_ID = "x-client";
process.env.X_CLIENT_SECRET = "x-secret";
process.env.PLATFORMS_ENABLED = "";

const { attemptResult, directAccessToken, finishConnect, finishDirectConnect, sendToX, showAccount, startConnect, syncAccounts } = await import("../src/server/accounts");
const { sealTokens } = await import("../src/server/tokens");

const space = (id: string) => ({ id, name: id, timezone: "Asia/Kolkata", externalUserId: `ext-${id}`, role: "OWNER" as const });
const page = (id: number, over: Row = {}) => ({ id, platform_name: "facebook", account_name: `Page ${id}`, platform_user_id: `fb${id}`, connected: true, ...over });
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

let remote: ReturnType<typeof page>[];
let muapiFails: number; // How many of the next account lists fail.
let beforeList: () => void;
let sent: string;
let xReply: (path: string) => Response | Promise<Response>;

beforeEach(() => {
  db.socialAccount.length = 0;
  db.connectAttempt.length = 0;
  remote = [];
  muapiFails = 0;
  beforeList = () => {};
  xReply = () => reply(404, {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname !== "127.0.0.1") return xReply(url.pathname);
    if (url.pathname.endsWith("connect-url")) {
      sent = JSON.parse(String(init!.body)).redirect_to;
      return reply(200, { url: "https://facebook.example/o" });
    }
    if (muapiFails > 0) {
      muapiFails--;
      return reply(500, {});
    }
    beforeList();
    return reply(200, remote);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const start = async (workspace: string, user = `u-${workspace}`) => {
  const { attempt } = await startConnect(space(workspace), user, "facebook");
  return { attempt, state: sent.split("/").pop()! };
};
const rows = (workspace: string) => db.socialAccount.filter((a) => a.workspaceId === workspace);
const account = (over: Row) => {
  const row: Row & { id: string } = { id: `acc${++db.seq}`, workspaceId: "a", platform: "FACEBOOK", name: "Page", status: "ACTIVE", muapiAccountId: null, claimKey: null, tokenCipher: null, tokenExpiresAt: null, connectedAt: new Date(), lastCheckedAt: null, updatedAt: new Date(0), createdAt: new Date(), ...over };
  db.socialAccount.push(row);
  return row;
};
const xAccount = (tokens: { access: string; refresh: string | null; expiresAt: number }, over: Row = {}) =>
  account({ platform: "X", name: "@asha", platformUserId: "9", claimKey: "x:9", tokenCipher: sealTokens(tokens), tokenExpiresAt: new Date(tokens.expiresAt), ...over });
const hour = 3_600_000;

describe("returning from a sign-in", () => {
  it("rides out one dropped reply", async () => {
    const s = await start("a");
    remote = [page(1)];
    muapiFails = 1;
    expect((await finishConnect("u-a", s.state)).result).toBe("connected");
    expect(rows("a")).toHaveLength(1);
  });

  it("can still add the account on the next try after a failed return", async () => {
    const first = await start("a");
    remote = [page(1)];
    muapiFails = 2;
    await expect(finishConnect("u-a", first.state)).rejects.toThrow();
    expect(await attemptResult("a", "u-a", first.attempt)).toBe("failed");
    // The social service now already lists the Page. It must not count as "already there".
    const second = await start("a");
    expect((await finishConnect("u-a", second.state)).result).toBe("connected");
    expect(rows("a")).toHaveLength(1);
  });

  it("can still add it after coming back too late", async () => {
    const first = await start("a");
    remote = [page(1)];
    db.connectAttempt[0].expiresAt = new Date(0);
    expect((await finishConnect("u-a", first.state)).result).toBe("expired");
    expect(await attemptResult("a", "u-a", first.attempt)).toBe("expired");
    const second = await start("a");
    expect((await finishConnect("u-a", second.state)).result).toBe("connected");
  });

  it("never collects an account someone else signed in to with your link", async () => {
    const first = await start("a");
    remote = [page(1)];
    expect((await finishConnect("victim", first.state)).result).toBe("expired");
    const second = await start("a");
    expect((await finishConnect("u-a", second.state)).result).toBe("none");
    expect(rows("a")).toHaveLength(0);
  });

  it("does not turn a switched-off account back on while recovering", async () => {
    const first = await start("a");
    muapiFails = 2;
    await expect(finishConnect("u-a", first.state)).rejects.toThrow();
    remote = [page(1)];
    account({ muapiAccountId: 1, claimKey: "facebook:fb1", status: "DISCONNECTED" });
    const second = await start("a");
    expect((await finishConnect("u-a", second.state)).result).toBe("none");
    expect(rows("a")[0].status).toBe("DISCONNECTED");
  });

  it("moves an account the other workspace switched off, and only then", async () => {
    const held = account({ workspaceId: "b", muapiAccountId: 5, claimKey: "facebook:fb1" });
    let s = await start("a");
    remote = [page(1)];
    expect((await finishConnect("u-a", s.state)).result).toBe("taken");
    held.status = "DISCONNECTED";
    remote = [];
    s = await start("a");
    remote = [page(1)];
    expect((await finishConnect("u-a", s.state)).result).toBe("connected");
    expect(held).toMatchObject({ claimKey: null, muapiAccountId: null, status: "DISCONNECTED" });
    expect(rows("a")[0]).toMatchObject({ claimKey: "facebook:fb1", status: "ACTIVE" });
  });

  it("says when only some accounts could be added", async () => {
    account({ workspaceId: "b", muapiAccountId: 5, claimKey: "facebook:fb2" });
    const s = await start("a");
    remote = [page(1), page(2)];
    expect((await finishConnect("u-a", s.state)).result).toBe("partial");
    expect(await attemptResult("a", "u-a", s.attempt)).toBe("partial");
  });

  it("tells a platform error apart from the person saying no", async () => {
    process.env.PLATFORMS_ENABLED = "x";
    for (const [broken, expected] of [[true, "failed"], [false, "none"]] as const) {
      const { url, attempt } = await startConnect(space("a"), "u-a", "x_twitter");
      const state = new URL(url).searchParams.get("state")!;
      expect((await finishDirectConnect("x", "u-a", state, null, broken)).result).toBe(expected);
      expect(await attemptResult("a", "u-a", attempt)).toBe(expected);
    }
    process.env.PLATFORMS_ENABLED = "";
  });

  it("refuses to start a direct platform that is switched off", async () => {
    process.env.PLATFORMS_ENABLED = "facebook";
    await expect(startConnect(space("a"), "u-a", "x_twitter")).rejects.toMatchObject({ code: "PLATFORM_OFF" });
    process.env.PLATFORMS_ENABLED = "";
  });
});

describe("checking channel status", () => {
  it("says when it could not check, and changes nothing", async () => {
    const row = account({ muapiAccountId: 1 });
    muapiFails = 1;
    const unchecked = vi.fn();
    await syncAccounts(space("a"), 0, unchecked);
    expect(unchecked).toHaveBeenCalled();
    expect(row).toMatchObject({ status: "ACTIVE", lastCheckedAt: null });
  });

  it("moves updatedAt only when the state changes, so the reconnect notice is not repeated", async () => {
    const row = account({ muapiAccountId: 1, status: "NEEDS_RECONNECT", updatedAt: new Date(1000) });
    await syncAccounts(space("a"), 0);
    expect(row.updatedAt).toEqual(new Date(1000));
    expect(row.lastCheckedAt).toBeInstanceOf(Date);
    row.lastCheckedAt = null;
    remote = [page(1)];
    await syncAccounts(space("a"), 0);
    expect(row.status).toBe("ACTIVE");
    expect(row.updatedAt).not.toEqual(new Date(1000));
  });

  it("does not overwrite a reconnect that finished while it was asking", async () => {
    const row = account({ muapiAccountId: 1 });
    beforeList = () => (row.lastCheckedAt = new Date(Date.now() + 1000));
    await syncAccounts(space("a"), 0);
    expect(row.status).toBe("ACTIVE");
  });

  it("flags direct accounts that can no longer post", async () => {
    const ended = xAccount({ access: "a", refresh: null, expiresAt: Date.now() - hour }, { claimKey: "x:1" });
    const renews = xAccount({ access: "a", refresh: "r", expiresAt: Date.now() - hour }, { claimKey: "x:2" });
    const unreadable = account({ platform: "X", tokenCipher: "v1.bad.bad.bad", claimKey: "x:3" });
    const moved = account({ claimKey: "x:4" }); // No sign-in left, as after turning on a moved account.
    await syncAccounts(space("a"));
    expect([ended.status, renews.status, unreadable.status, moved.status]).toEqual(["NEEDS_RECONNECT", "ACTIVE", "NEEDS_RECONNECT", "NEEDS_RECONNECT"]);
  });

  it("warns before a sign-in that cannot renew itself ends, without exposing tokens", () => {
    const soon = Date.now() + 24 * hour;
    const shown = showAccount(xAccount({ access: "secret", refresh: null, expiresAt: soon }) as never);
    expect(shown.expires_at).toEqual(new Date(soon));
    expect(JSON.stringify(shown)).not.toMatch(/secret|tokenCipher/);
    expect(showAccount(xAccount({ access: "a", refresh: "r", expiresAt: soon }) as never).expires_at).toBeNull();
    expect(showAccount(xAccount({ access: "a", refresh: null, expiresAt: soon + 30 * 24 * hour }) as never).expires_at).toBeNull();
  });
});

describe("direct sign-ins", () => {
  const old = () => ({ access: "old", refresh: "r1", expiresAt: Date.now() - hour });

  it("uses the token another request just renewed instead of signing the account out", async () => {
    const row = xAccount(old());
    xReply = () => {
      row.tokenCipher = sealTokens({ access: "theirs", refresh: "r2", expiresAt: Date.now() + hour });
      return reply(400, { error: "invalid_grant" });
    };
    expect((await directAccessToken("a", row.id)).access).toBe("theirs");
    expect(row.status).toBe("ACTIVE");
  });

  it.each([
    ["a revoked token", 400, { error: "invalid_request", error_description: "Value passed for the token was invalid." }],
    ["an ended grant", 400, { error: "invalid_grant" }],
  ])("asks for a reconnect after %s", async (_name, status, body) => {
    const row = xAccount(old());
    xReply = () => reply(status, body);
    await expect(directAccessToken("a", row.id)).rejects.toMatchObject({ code: "SIGNED_OUT" });
    expect(row.status).toBe("NEEDS_RECONNECT");
  });

  it("keeps the account on, and says nothing was sent, when the platform is down", async () => {
    const row = xAccount(old());
    xReply = () => reply(503, {});
    await expect(directAccessToken("a", row.id)).rejects.toMatchObject({ status: 424 });
    expect(row.status).toBe("ACTIVE");
  });

  it("asks for a reconnect when the stored sign-in cannot be read", async () => {
    const row = account({ platform: "X", tokenCipher: "v1.bad.bad.bad" });
    await expect(directAccessToken("a", row.id)).rejects.toMatchObject({ code: "SIGNED_OUT" });
    expect(row.status).toBe("NEEDS_RECONNECT");
  });

  it("marks the account when the platform refuses a post because access was removed", async () => {
    const row = xAccount({ access: "revoked", refresh: "r", expiresAt: Date.now() + hour });
    xReply = () => reply(401, {});
    await expect(sendToX("a", row.id, "Hello")).rejects.toMatchObject({ code: "SIGNED_OUT" });
    expect(row.status).toBe("NEEDS_RECONNECT");
  });
});
