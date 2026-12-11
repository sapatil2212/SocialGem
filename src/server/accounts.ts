import { createHash, randomBytes } from "node:crypto";
import type { Platform, SocialAccount } from "@prisma/client";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { dataFor, fromPlatform, toPlatform } from "./data";
import { appBase, signedOut, type DirectProvider, type DirectTokens, type DirectUser } from "./direct";
import { HttpError, isUniqueClash } from "./errors";
import { linkedinCreatePost, linkedinProvider } from "./linkedin";
import { connectUrl, enabledPlatforms, muapiReady, platformKey, remoteAccounts, type RemoteAccount } from "./muapi";
import { readPostMedia } from "./storage";
import { pinterestBoards, pinterestCreatePin, pinterestProvider, type PinInput } from "./pinterest";
import { hasChannelRoom } from "./plan";
import { openTokens, sealTokens, tokenKeyReady } from "./tokens";
import type { CurrentWorkspace } from "./workspaces";
import { pkceVerifier, xCreatePost, xProvider } from "./x";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const claimKey = (a: RemoteAccount) => (a.platformUserId ? `${a.platform}:${a.platformUserId}` : `muapi:${a.id}`);

// A sign-in is treated as over a little before it really is, so nothing is sent with a dying token.
const EXPIRY_MARGIN = 5 * 60_000;
const WARN_BEFORE = 7 * 86_400_000;

/** The tokens of a direct connection, or null when the record can no longer be read. */
function readable(cipher: string) {
  try {
    return openTokens<DirectTokens>(cipher);
  } catch {
    return null;
  }
}

/** When a sign-in that cannot renew itself (LinkedIn) is about to end, so it can be redone in time. */
function endsSoon(a: SocialAccount) {
  if (a.status !== "ACTIVE" || !a.tokenCipher || !a.tokenExpiresAt || a.tokenExpiresAt.getTime() > Date.now() + WARN_BEFORE) return null;
  const tokens = readable(a.tokenCipher);
  return tokens && !tokens.refresh ? a.tokenExpiresAt : null;
}

export const showAccount = (a: SocialAccount) => ({
  id: a.id,
  platform_name: fromPlatform(a.platform),
  account_name: a.name,
  status: a.status,
  connected: a.status === "ACTIVE",
  connected_at: a.connectedAt,
  expires_at: endsSoon(a),
});

/** True when we can tell, without asking anyone, that this account can no longer post. */
function cannotPost(a: SocialAccount) {
  if (a.muapiAccountId) return false;
  if (!a.tokenCipher) return true; // Moved to another workspace, or never signed in.
  if (!tokenKeyReady()) return false; // A server setting is missing: not the customer's sign-in.
  const tokens = readable(a.tokenCipher);
  return !tokens || (!tokens.refresh && tokens.expiresAt < Date.now() + EXPIRY_MARGIN);
}

/**
 * Refreshes the status of accounts we already hold. Never adds one: that needs a connect flow.
 * `onUnchecked` is called when the social service could not be asked, so the page can say so.
 */
export async function syncAccounts(workspace: CurrentWorkspace, maxAgeSeconds = 300, onUnchecked?: () => void) {
  const { accounts } = dataFor(workspace.id);
  const startedAt = new Date();
  const known = await accounts.list();
  let changed = false;

  // Direct connections (X, LinkedIn, Pinterest) are not held by MuAPI, so their own sign-in decides.
  for (const a of known.filter((a) => a.status === "ACTIVE" && cannotPost(a))) {
    await prisma.socialAccount.updateMany({ where: { id: a.id, workspaceId: workspace.id, status: "ACTIVE" }, data: { status: "NEEDS_RECONNECT", lastCheckedAt: new Date() } });
    changed = true;
  }

  const viaMuapi = known.filter((a) => a.muapiAccountId !== null);
  const stale = viaMuapi.some((a) => !a.lastCheckedAt || a.lastCheckedAt.getTime() < Date.now() - maxAgeSeconds * 1000);
  if (stale && muapiReady()) {
    // (Switched-off accounts are not listed here, so a refresh never turns them back on.)
    const remote = await remoteAccounts(workspace.externalUserId).catch(() => null);
    if (!remote) onUnchecked?.();
    for (const a of remote ? viaMuapi : []) {
      const status = remote!.find((r) => r.id === a.muapiAccountId)?.connected ? "ACTIVE" : "NEEDS_RECONNECT";
      await prisma.socialAccount.updateMany({
        // Not if it was written while we were asking: a reconnect that just finished knows better.
        where: { id: a.id, workspaceId: workspace.id, status: { not: "DISCONNECTED" }, OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: startedAt } }] },
        // updatedAt marks a change of state (the "reconnect" notice is keyed on it), so a check that changes nothing keeps it.
        data: { status, lastCheckedAt: new Date(), ...(status === a.status ? { updatedAt: a.updatedAt } : {}) },
      });
      changed = true;
    }
  }
  return changed ? accounts.list() : known;
}

export async function startConnect(workspace: CurrentWorkspace, userId: string, platform: string) {
  const direct = directProvider(platform);
  if (direct) return startDirectConnect(direct, workspace, userId);
  const nonce = randomBytes(24).toString("base64url");
  const base = appBase();
  if (!/^https?:\/\//.test(base)) throw new HttpError(503, "NOT_CONFIGURED", "Connecting is not set up on the server yet.");
  const before = await remoteAccounts(workspace.externalUserId);
  const url = await connectUrl(workspace.externalUserId, platform, `${base}/connect/callback/${nonce}`);
  const attempt = await prisma.connectAttempt.create({
    data: {
      workspaceId: workspace.id, userId, platform: toPlatform(platform), nonceHash: hash(nonce),
      // Only those connected now, so that both new and restored connections stand out later.
      knownAccounts: await baseline(workspace.id, userId, toPlatform(platform), before.filter((a) => a.connected).map((a) => a.id)),
      expiresAt: new Date(Date.now() + 15 * 60_000),
    },
  });
  return { url, attempt: attempt.id };
}

// Why a return can end without the account being saved, although the sign-in itself worked.
const UNFINISHED = ["provider", "working", "late"];
// Accounts skipped for lack of room on the plan, which an upgrade or a freed place can let in later.
const NO_ROOM = "limit" as const;

/**
 * What counts as "already there" for a new attempt. If this person's last return failed on our
 * side, the account it brought is held by the social service but not by us; counting it as old
 * would mean it could never be added again. Only a return by the person who started counts, so
 * a link sent to someone else still cannot collect their account.
 */
async function baseline(workspaceId: string, userId: string, platform: Platform, connected: number[]) {
  const last = await prisma.connectAttempt.findFirst({
    where: { workspaceId, userId, platform, OR: [{ status: "FAILED", error: { in: UNFINISHED }, createdAt: { gt: new Date(Date.now() - 86_400_000) } }, { error: NO_ROOM }] },
    orderBy: { createdAt: "desc" },
    select: { knownAccounts: true },
  });
  if (!last) return connected;
  const then = new Set(Array.isArray(last.knownAccounts) ? last.knownAccounts : []);
  const held = await prisma.socialAccount.findMany({ where: { muapiAccountId: { in: connected } }, select: { muapiAccountId: true } });
  const ours = new Set(held.map((a) => a.muapiAccountId));
  return connected.filter((id) => then.has(id) || ours.has(id));
}

/** What the waiting page may know about its own attempt. Never changes anything. */
export async function attemptResult(workspaceId: string, userId: string, id: string): Promise<ConnectResult | "waiting" | null> {
  const attempt = await prisma.connectAttempt.findFirst({ where: { id, workspaceId, userId }, select: { status: true, error: true, expiresAt: true } });
  if (!attempt) return null;
  if (attempt.status === "COMPLETED") return attempt.error === "taken" ? "partial" : attempt.error === NO_ROOM ? "limited" : "connected";
  if (attempt.status === "FAILED" && attempt.error === "working") return attempt.expiresAt < new Date() ? "failed" : "waiting";
  if (attempt.status === "FAILED" && attempt.error === "late") return "expired";
  if (attempt.status === "FAILED") return attempt.error === "none" || attempt.error === "taken" || attempt.error === NO_ROOM ? attempt.error : "failed";
  return attempt.expiresAt < new Date() ? "expired" : "waiting";
}

/**
 * Saves a signed-in account to a workspace. One social account belongs to one workspace; if the
 * other one has switched it off, signing in here moves it.
 */
async function claim(workspaceId: string, claimKey: string, save: () => Promise<void>): Promise<"added" | "taken"> {
  const attempt = async () => {
    try {
      await save();
      return "added" as const;
    } catch (error) {
      if (isUniqueClash(error)) return "taken" as const;
      throw error;
    }
  };
  if ((await attempt()) === "added") return "added";
  const released = await prisma.socialAccount.updateMany({
    where: { claimKey, workspaceId: { not: workspaceId }, status: "DISCONNECTED" },
    data: { claimKey: null, muapiAccountId: null, tokenCipher: null, tokenExpiresAt: null },
  });
  return released.count ? attempt() : "taken";
}

async function adopt(workspaceId: string, a: RemoteAccount) {
  const data = {
    name: a.name, platformUserId: a.platformUserId, muapiAccountId: a.id, claimKey: claimKey(a), status: "ACTIVE" as const,
    connectedAt: new Date(), disconnectedAt: null, lastCheckedAt: new Date(),
  };
  const same = { OR: [{ muapiAccountId: a.id }, { claimKey: data.claimKey }] };
  // One sign-in can bring many Pages, so each is checked against the plan.
  if (!(await hasChannelRoom(workspaceId, same))) return NO_ROOM;
  return claim(workspaceId, data.claimKey, async () => {
    const own = await prisma.socialAccount.updateMany({ where: { workspaceId, ...same }, data });
    if (!own.count) await prisma.socialAccount.create({ data: { ...data, workspaceId, platform: toPlatform(a.platform) } });
  });
}

/**
 * "partial": some were saved and some belong to another workspace. "limited": some were saved and
 * the plan has no room for the rest. "limit": the plan had no room for any.
 */
export type ConnectResult = "connected" | "partial" | "limited" | "limit" | "taken" | "none" | "expired" | "failed";

/** Only the person who started, only once, and only accounts that appeared during this attempt. */
export async function finishConnect(userId: string, nonce: string): Promise<{ result: ConnectResult; workspaceId?: string }> {
  const attempt = await prisma.connectAttempt.findUnique({ where: { nonceHash: hash(nonce) }, include: { workspace: { select: { externalUserId: true, archivedAt: true, members: { where: { userId }, select: { role: true } } } } } });
  if (!attempt || attempt.userId !== userId || attempt.workspace.archivedAt || !attempt.workspace.members.length) return { result: "expired" };
  const claimed = await prisma.connectAttempt.updateMany({ where: { id: attempt.id, status: "PENDING", expiresAt: { gt: new Date() } }, data: { status: "FAILED", error: "working" } });
  if (!claimed.count) {
    // Back too late: remembered, so the next try can still add what they signed in to.
    await prisma.connectAttempt.updateMany({ where: { id: attempt.id, status: "PENDING" }, data: { status: "FAILED", error: "late" } });
    return { result: "expired" };
  }

  try {
    const before = new Set(Array.isArray(attempt.knownAccounts) ? attempt.knownAccounts : []);
    // Asked twice: the person has already signed in, so one dropped reply should not undo that.
    const remote = await remoteAccounts(attempt.workspace.externalUserId).catch(async () => {
      await sleep(1000);
      return remoteAccounts(attempt.workspace.externalUserId);
    });
    const fresh = remote.filter((a) => a.connected && a.platform === platformKey(attempt.platform) && !before.has(a.id));
    const results = [];
    for (const account of fresh) results.push(await adopt(attempt.workspaceId, account));
    const added = results.includes("added");
    const taken = results.includes("taken");
    const full = results.includes(NO_ROOM);
    const result: ConnectResult = added ? (full ? "limited" : taken ? "partial" : "connected") : full ? NO_ROOM : taken ? "taken" : "none";
    await prisma.connectAttempt.update({
      where: { id: attempt.id },
      data: added ? { status: "COMPLETED", error: full ? NO_ROOM : taken ? "taken" : null } : { status: "FAILED", error: result },
    });
    return { result, workspaceId: attempt.workspaceId };
  } catch (error) {
    await prisma.connectAttempt.update({ where: { id: attempt.id }, data: { status: "FAILED", error: "provider" } });
    throw error;
  }
}

// ---- Direct connections (X, LinkedIn, Pinterest): each customer's own sign-in, not MuAPI ----

const DIRECT: Record<string, DirectProvider> = { x: xProvider, linkedin: linkedinProvider, pinterest: pinterestProvider };
export const directProvider = (key: string) => DIRECT[platformKey(key)];
const STATE = /^[\w-]{32}$/;

async function startDirectConnect(provider: DirectProvider, workspace: CurrentWorkspace, userId: string) {
  if (!enabledPlatforms().includes(provider.key) || !provider.ready()) throw new HttpError(400, "PLATFORM_OFF", "That platform is not available yet.");
  const state = randomBytes(24).toString("base64url");
  const verifier = pkceVerifier();
  const attempt = await prisma.connectAttempt.create({
    data: { workspaceId: workspace.id, userId, platform: provider.platform, nonceHash: hash(state), knownAccounts: [], codeVerifier: verifier, expiresAt: new Date(Date.now() + 15 * 60_000) },
  });
  return { url: provider.authorizeUrl(state, verifier), attempt: attempt.id };
}

/**
 * Same rules as finishConnect: only the person who started, only once. code is null when they said no;
 * `broken` when the platform sent them back with an error of its own instead.
 */
export async function finishDirectConnect(providerKey: string, userId: string, state: string, code: string | null, broken = false): Promise<{ result: ConnectResult; workspaceId?: string }> {
  const provider = directProvider(providerKey);
  if (!provider || !STATE.test(state)) return { result: "expired" };
  const attempt = await prisma.connectAttempt.findUnique({ where: { nonceHash: hash(state) }, include: { workspace: { select: { archivedAt: true, members: { where: { userId }, select: { role: true } } } } } });
  if (!attempt || attempt.platform !== provider.platform || attempt.userId !== userId || attempt.workspace.archivedAt || !attempt.workspace.members.length) return { result: "expired" };
  const claimed = await prisma.connectAttempt.updateMany({ where: { id: attempt.id, status: "PENDING", expiresAt: { gt: new Date() } }, data: { status: "FAILED", error: "working", codeVerifier: null } });
  if (!claimed.count || !attempt.codeVerifier) return { result: "expired" };
  if (broken) {
    await prisma.connectAttempt.update({ where: { id: attempt.id }, data: { error: "provider" } });
    return { result: "failed", workspaceId: attempt.workspaceId };
  }
  if (!code) {
    await prisma.connectAttempt.update({ where: { id: attempt.id }, data: { error: "none" } });
    return { result: "none", workspaceId: attempt.workspaceId };
  }
  try {
    const tokens = await provider.exchange(code, attempt.codeVerifier);
    const user = await provider.me(tokens.access);
    const result = await adoptDirect(provider, attempt.workspaceId, user, tokens);
    await prisma.connectAttempt.update({ where: { id: attempt.id }, data: result === "added" ? { status: "COMPLETED", error: null } : { error: result } });
    return { result: result === "added" ? "connected" : result, workspaceId: attempt.workspaceId };
  } catch (error) {
    await prisma.connectAttempt.update({ where: { id: attempt.id }, data: { error: "provider" } });
    throw error;
  }
}

async function adoptDirect(provider: DirectProvider, workspaceId: string, user: DirectUser, tokens: DirectTokens) {
  const data = {
    name: user.name, platformUserId: user.id, claimKey: `${provider.key}:${user.id}`, avatarUrl: user.avatarUrl,
    tokenCipher: sealTokens(tokens), tokenExpiresAt: new Date(tokens.expiresAt),
    status: "ACTIVE" as const, connectedAt: new Date(), disconnectedAt: null, lastCheckedAt: new Date(),
  };
  if (!(await hasChannelRoom(workspaceId, { claimKey: data.claimKey }))) return NO_ROOM;
  return claim(workspaceId, data.claimKey, async () => {
    const own = await prisma.socialAccount.updateMany({ where: { workspaceId, claimKey: data.claimKey }, data });
    if (!own.count) await prisma.socialAccount.create({ data: { ...data, workspaceId, platform: provider.platform } });
  });
}

/** A working token for one directly connected account, refreshed (and saved) when it is about to run out. */
export async function directAccessToken(workspaceId: string, accountId: string, tries = 0): Promise<{ access: string; memberId: string }> {
  const account = await prisma.socialAccount.findFirst({ where: { id: accountId, workspaceId, platform: { in: ["X", "LINKEDIN", "PINTEREST"] } }, select: { id: true, platform: true, status: true, tokenCipher: true, platformUserId: true } });
  if (!account?.tokenCipher || account.status !== "ACTIVE") throw new HttpError(400, "ACCOUNT", "Choose a connected account.");
  const provider = directProvider(fromPlatform(account.platform))!;
  const memberId = account.platformUserId ?? "";
  const signOut = () => markSignedOut(provider, workspaceId, account.id, account.tokenCipher!);
  const tokens = tokenKeyReady() ? readable(account.tokenCipher) : openTokens<DirectTokens>(account.tokenCipher);
  if (!tokens) return signOut(); // The encryption key changed: only signing in again can fix it.
  if (tokens.expiresAt > Date.now() + EXPIRY_MARGIN) return { access: tokens.access, memberId };
  if (!tokens.refresh || !provider.refresh) return signOut();
  let fresh: DirectTokens;
  try {
    fresh = await provider.refresh(tokens.refresh);
  } catch (error) {
    if (error instanceof HttpError && error.code === "SIGNED_OUT") {
      // X accepts a refresh token once. If another request used it first, its new one is the one to use.
      if (tries < 2) {
        await sleep(500);
        const latest = await prisma.socialAccount.findFirst({ where: { id: account.id, workspaceId }, select: { tokenCipher: true } });
        if (latest?.tokenCipher && latest.tokenCipher !== account.tokenCipher) return directAccessToken(workspaceId, accountId, tries + 1);
      }
      return signOut();
    }
    // Nothing has been sent yet, so say so: otherwise a post would be reported as "might have gone out".
    if (error instanceof HttpError && error.status >= 500) throw new HttpError(424, "PROVIDER", `${provider.label} did not respond, so nothing was sent. Please try again.`);
    throw error;
  }
  // X replaces the refresh token on every use, so the new one must be saved (others keep the old one).
  const saved = await prisma.socialAccount.updateMany({
    where: { id: account.id, workspaceId, tokenCipher: account.tokenCipher },
    data: { tokenCipher: sealTokens({ ...fresh, refresh: fresh.refresh ?? tokens.refresh }), tokenExpiresAt: new Date(fresh.expiresAt), lastCheckedAt: new Date() },
  });
  if (!saved.count && tries < 2) return directAccessToken(workspaceId, accountId, tries + 1); // Another request refreshed it first.
  return { access: fresh.access, memberId };
}

/** Only while the same sign-in is still stored, so a reconnect that just happened is left alone. */
async function markSignedOut(provider: DirectProvider, workspaceId: string, accountId: string, tokenCipher: string): Promise<never> {
  await prisma.socialAccount.updateMany({ where: { id: accountId, workspaceId, status: "ACTIVE", tokenCipher }, data: { status: "NEEDS_RECONNECT", lastCheckedAt: new Date() } });
  throw signedOut(provider.label);
}

/** Runs one call with the account's token. If the platform says the sign-in has ended, the account says so too. */
async function withSignIn<T>(workspaceId: string, accountId: string, work: (token: { access: string; memberId: string }) => Promise<T>) {
  const token = await directAccessToken(workspaceId, accountId);
  try {
    return await work(token);
  } catch (error) {
    if (error instanceof HttpError && error.code === "SIGNED_OUT") {
      await prisma.socialAccount.updateMany({ where: { id: accountId, workspaceId, status: "ACTIVE" }, data: { status: "NEEDS_RECONNECT", lastCheckedAt: new Date() } });
    }
    throw error;
  }
}

/** Sends one post to X now. For the publishing engine (M4); no route calls it yet. */
export async function sendToX(workspaceId: string, accountId: string, text: string) {
  if (!text.trim()) throw new HttpError(400, "EMPTY", "X needs some text.");
  if ([...text].length > 280) throw new HttpError(400, "TOO_LONG", "Keep X posts to 280 characters.");
  return withSignIn(workspaceId, accountId, ({ access }) => xCreatePost(access, text));
}

/** Sends one post to a LinkedIn profile now. For the publishing engine (M4); no route calls it yet. */
export async function sendToLinkedIn(workspaceId: string, accountId: string, text: string, mediaUrl = "") {
  if (!text.trim()) throw new HttpError(400, "EMPTY", "LinkedIn needs some text.");
  if ([...text].length > 3000) throw new HttpError(400, "TOO_LONG", "Keep LinkedIn posts to 3,000 characters.");
  let media = mediaUrl ? await readPostMedia(mediaUrl) : null;
  // LinkedIn takes JPG, PNG and GIF pictures; others (WebP) are turned into JPG first.
  if (media && !media.video && !/^image\/(jpeg|png|gif)$/.test(media.contentType)) {
    const bytes = await sharp(media.bytes, { limitInputPixels: 50_000_000 }).rotate().jpeg({ quality: 90 }).toBuffer().catch(() => null);
    if (!bytes) throw new HttpError(400, "MEDIA", "The picture could not be read.");
    media = { bytes, contentType: "image/jpeg", video: false };
  }
  return withSignIn(workspaceId, accountId, ({ access, memberId }) => linkedinCreatePost(access, memberId, text, media));
}

/** The boards of a connected Pinterest account, for choosing where a Pin goes. */
export async function pinterestBoardsFor(workspaceId: string, accountId: string) {
  return withSignIn(workspaceId, accountId, ({ access }) => pinterestBoards(access));
}

/** Creates one Pin now. Pinterest needs a public image and a board. For the publishing engine (M4); no route calls it yet. */
export async function sendToPinterest(workspaceId: string, accountId: string, pin: PinInput) {
  if (!/^https:\/\//.test(pin.imageUrl)) throw new HttpError(400, "MEDIA", "Pinterest needs a photo.");
  if (!pin.boardId) throw new HttpError(400, "BOARD", "Choose a Pinterest board.");
  if ([...pin.title].length > 100) throw new HttpError(400, "TOO_LONG", "Keep the Pinterest title to 100 characters.");
  if ([...pin.description].length > 500) throw new HttpError(400, "TOO_LONG", "Keep the Pinterest description to 500 characters.");
  return withSignIn(workspaceId, accountId, ({ access }) => pinterestCreatePin(access, pin));
}
