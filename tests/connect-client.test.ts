import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECT_START_FAILED, openConnect } from "../src/lib/connect-client";

// The browser half of connecting a channel, with a stand-in window and server.
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const started = () => json(200, { url: "https://signin.example/o", attempt: "t1" });

let popup: { closed: boolean; close: ReturnType<typeof vi.fn>; location: { replace: ReturnType<typeof vi.fn> } } | null;
let assign: ReturnType<typeof vi.fn>;
let replies: (() => Response | Promise<Response>)[];

beforeEach(() => {
  vi.useFakeTimers();
  popup = { closed: false, close: vi.fn(), location: { replace: vi.fn() } };
  assign = vi.fn();
  replies = [];
  vi.stubGlobal("window", { open: () => popup, location: { assign } });
  vi.stubGlobal("fetch", async () => replies.shift()!());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Runs the polling clock until the connect call settles. */
async function settle<T>(work: Promise<T>) {
  let done = false;
  const result = work.finally(() => (done = true));
  result.catch(() => {});
  while (!done) await vi.advanceTimersByTimeAsync(2000);
  return result;
}

describe("starting a connection", () => {
  it.each([
    ["the network is down", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the server sends a web page", () => new Response("<html>502</html>", { status: 502 })],
  ])("gives a plain message when %s, and closes the empty window", async (_name, answer) => {
    replies = [answer];
    await expect(openConnect("facebook")).rejects.toThrow(CONNECT_START_FAILED);
    expect(popup!.close).toHaveBeenCalled();
  });

  it("passes on the server's own reason", async () => {
    replies = [() => json(402, { error: "All channels are in use." })];
    await expect(openConnect("facebook")).rejects.toThrow("All channels are in use.");
  });

  it("does not open the sign-in page after Cancel", async () => {
    const controller = new AbortController();
    replies = [() => (controller.abort(), started())];
    expect(await openConnect("facebook", controller.signal)).toBeNull();
    expect(popup!.location.replace).not.toHaveBeenCalled();
    expect(popup!.close).toHaveBeenCalled();
  });

  it("offers the link instead of leaving the page when the window is blocked", async () => {
    popup = null;
    const onLink = vi.fn();
    replies = [started, () => json(200, { result: "connected" })];
    expect(await settle(openConnect("facebook", undefined, onLink))).toBe("connected");
    expect(onLink).toHaveBeenCalledWith("https://signin.example/o", true);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("waiting for the sign-in", () => {
  it("keeps asking through a dropped request and a server hiccup", async () => {
    replies = [started, () => Promise.reject(new TypeError("offline")), () => json(503, {}), () => json(200, { result: "waiting" }), () => json(200, { result: "taken" })];
    expect(await settle(openConnect("facebook"))).toBe("taken");
  });

  it.each([[401, "signedout"], [404, "expired"]])("ends on %s", async (status, result) => {
    replies = [started, () => json(status, {})];
    expect(await settle(openConnect("facebook"))).toBe(result);
  });

  it("stops at once when cancelled", async () => {
    const controller = new AbortController();
    replies = [started];
    const waiting = openConnect("facebook", controller.signal);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    expect(await waiting).toBeNull();
  });

  it("gives up after the link has expired", async () => {
    replies = Array.from({ length: 600 }, () => () => json(200, { result: "waiting" }));
    replies.unshift(started);
    expect(await settle(openConnect("facebook"))).toBe("expired");
  });
});
