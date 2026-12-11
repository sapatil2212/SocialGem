import { inWorkspace } from "./workspace-client";

export const ACCOUNTS_CHANNEL = "sg-accounts";

export const CONNECT_MESSAGES = {
  connected: "Account connected.",
  partial: "Connected. Some accounts were skipped because another workspace is using them.",
  limited: "Connected, but some accounts were skipped because your plan has no free profiles left. Upgrade, or switch one off and connect again.",
  limit: "Not connected: all the social profiles on your plan are in use. Switch one off, or upgrade in Plans & billing.",
  taken: "That account is in use in another workspace. Disconnect it there, then connect it here.",
  none: "No new account was connected. If you chose one that was already listed, it stays as it was.",
  expired: "That sign-in link has expired. Please try again.",
  failed: "The connection did not finish. Please try again in a moment.",
  signedout: "You were signed out of SocialGem. Sign in again, then connect the account.",
};
export const CONNECT_START_FAILED = "We could not start the connection. Check your internet and try again.";

/** Tells every open tab that the list of accounts changed. */
export function announceAccounts() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(ACCOUNTS_CHANNEL);
  channel.postMessage("changed");
  channel.close();
}

export function onAccountsChanged(callback) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(ACCOUNTS_CHANNEL);
  channel.onmessage = callback;
  return () => channel.close();
}

/** Waits, but not once there is a reason to look: cancelled, the tab is opened again, or the sign-in page reports back. */
function pause(ms, signal) {
  return new Promise((resolve) => {
    const seen = () => document.visibilityState === "visible" && done();
    const done = () => {
      clearTimeout(timer);
      stop();
      signal?.removeEventListener("abort", done);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", seen);
      resolve();
    };
    const timer = setTimeout(done, ms);
    const stop = onAccountsChanged(done);
    signal?.addEventListener("abort", done);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", seen);
  });
}

/**
 * Opens the platform's sign-in screen and waits for the outcome: a key of CONNECT_MESSAGES,
 * or null when cancelled. Throws an Error with a plain message when it cannot start.
 * Must be called straight from a click, or the browser blocks the window.
 *
 * `onLink(url, blocked)` receives the sign-in address, so the page can offer it again if the
 * window was blocked or closed. Without it, a blocked window moves this tab there instead.
 * The window's "closed" flag is not trusted after that: some platforms detach it.
 */
export async function openConnect(platform, signal, onLink) {
  const popup = window.open("", "_blank", "popup,width=600,height=760");
  try {
    popup.document.title = "Opening sign-in";
    popup.document.body.textContent = "Opening the sign-in page…";
  } catch {
    // No window, or one we may not write to. It is only a placeholder.
  }

  let data = null;
  let message = CONNECT_START_FAILED;
  try {
    const response = await fetch(inWorkspace("/accounts/connect"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform }),
      signal: AbortSignal.timeout(45_000),
    });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.url) data = body;
    else if (body?.error) message = body.error;
  } catch {
    // Offline or timed out: the plain message above says so.
  }
  // Cancelled, or the person closed the empty window while we were getting the link.
  if (signal?.aborted || popup?.closed) {
    popup?.close();
    return null;
  }
  if (!data) {
    popup?.close();
    throw new Error(message);
  }

  if (popup) {
    // So the platform's page cannot redirect ours. It also means we cannot close it: the last page closes itself.
    popup.opener = null;
    popup.location.replace(data.url);
  } else if (!onLink) {
    window.location.assign(data.url);
    return new Promise(() => {});
  }
  onLink?.(data.url, !popup);

  // A little longer than the link lives, so the server gets to say how it ended.
  const until = Date.now() + 16 * 60_000;
  for (;;) {
    await pause(2000, signal);
    if (signal?.aborted) return null;
    const reply = await fetch(inWorkspace(`/accounts/connect/${data.attempt}`), { cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (signal?.aborted) return null;
    if (reply?.status === 401) return "signedout";
    if (reply?.status === 404) return "expired";
    const result = reply?.ok ? (await reply.json().catch(() => null))?.result : null;
    if (result && result !== "waiting") {
      if (["connected", "partial", "limited"].includes(result)) announceAccounts();
      return result;
    }
    // Checked after asking, so a tab that slept past the deadline still hears about a success.
    if (Date.now() >= until) return "expired";
  }
}
