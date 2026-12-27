import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pushToPlayer } from "@/lib/push-to-player";

/** Minimal chainable Supabase stub: each table returns queued data. */
function svcStub(tables: Record<string, unknown>) {
  const calls: string[] = [];
  const from = (table: string) => {
    calls.push(table);
    const chain: Record<string, unknown> = {};
    const self = () => chain;
    for (const m of ["select", "eq", "order", "limit", "delete", "in"]) {
      chain[m] = self;
    }
    chain.maybeSingle = async () => ({ data: tables[table] ?? null, error: null });
    chain.then = (resolve: (v: unknown) => void) =>
      resolve({ data: tables[table] ?? [], error: null });
    return chain;
  };
  return { svc: { from }, calls };
}

describe("pushToPlayer anti-spam rules", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "test-public";
    process.env.VAPID_PRIVATE_KEY = "test-private";
  });
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    vi.restoreAllMocks();
  });

  it("skips push while player is inside the app (fresh heartbeat)", async () => {
    const { svc, calls } = svcStub({
      players: { is_online: true, last_seen_at: new Date().toISOString() },
    });
    const res = await pushToPlayer(svc as never, "p1", {
      title: "PlayVault support",
      body: "hello",
    });
    expect(res).toEqual({ sent: 0, failed: 0, skipped: "in_app" });
    expect(calls).not.toContain("push_subscriptions");
  });

  it("skips repeat push inside a conversation burst", async () => {
    const now = Date.now();
    const { svc, calls } = svcStub({
      players: {
        is_online: false,
        last_seen_at: new Date(now - 3600_000).toISOString(),
      },
      chat_messages: [
        { created_at: new Date(now).toISOString() },
        { created_at: new Date(now - 60_000).toISOString() },
      ],
    });
    const res = await pushToPlayer(svc as never, "p1", {
      title: "PlayVault support",
      body: "second reply",
    });
    expect(res).toEqual({ sent: 0, failed: 0, skipped: "throttled" });
    expect(calls).not.toContain("push_subscriptions");
  });

  it("away player with read thread reaches subscriptions (no skip)", async () => {
    const { svc } = svcStub({
      players: { is_online: false, last_seen_at: null },
      chat_messages: [{ created_at: new Date().toISOString() }],
      push_subscriptions: [],
    });
    const res = await pushToPlayer(svc as never, "p1", {
      title: "PlayVault support",
      body: "new offer",
    });
    expect(res.skipped).toBeNull();
  });
});
