import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Composer ribbon dropdowns (2026-12-29): Games + Payment Methods
 * chips in the player chat, like the admin SEND bar. Payment pick
 * must name the method in the player's own message (admin thread)
 * and land the same payment_card an admin send produces. Blocked
 * players are stopped before any catalog/delivery work.
 */

const METHODS = [
  "select", "eq", "neq", "in", "is", "order", "limit", "single",
  "maybeSingle", "update", "delete", "upsert",
];
const sessionQueues: Record<string, unknown[]> = {};
const serviceQueues: Record<string, unknown[]> = {};
const inserts: { scope: string; table: string; row: Record<string, unknown> }[] = [];

function pop(queues: Record<string, unknown[]>, table: string) {
  const q = queues[table] ?? [];
  return q.length > 0 ? q.shift() : { data: [], error: null };
}

function recording(scope: string, table: string, result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of METHODS) q[m] = () => q;
  q.insert = (row: Record<string, unknown>) => {
    inserts.push({ scope, table, row });
    return q;
  };
  q.then = (resolve: (v: unknown) => void) => resolve(result);
  return q;
}

const getUser = vi.fn();
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: { getUser },
    from: (table: string) => recording("session", table, pop(sessionQueues, table)),
  }),
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (table: string) => recording("service", table, pop(serviceQueues, table)),
    channel: () => ({ send: async () => {} }),
  }),
}));

import { getChatCatalog, pickComposerGame, pickComposerMethod } from "../_actions";

const METHOD = {
  id: "cashapp",
  name: "Cash App",
  brand_color: "#00d54b",
  account_name: "Play Vault",
  handle: "$playvault",
  pay_link: "https://cash.app/$playvault",
  note: null,
  sort_order: 1,
};

beforeEach(() => {
  for (const k of Object.keys(sessionQueues)) delete sessionQueues[k];
  for (const k of Object.keys(serviceQueues)) delete serviceQueues[k];
  inserts.length = 0;
  getUser.mockReset();
  getUser.mockResolvedValue({
    data: { user: { id: "player-1", email: "p@test.com", user_metadata: {} } },
    error: null,
  });
});

describe("composer Games + Payment Methods dropdowns", () => {
  it("catalog lists games, methods and owned game ids", async () => {
    serviceQueues["games"] = [
      { data: [{ id: "orion", name: "Orion Stars" }], error: null },
    ];
    serviceQueues["payment_methods"] = [{ data: [METHOD], error: null }];
    sessionQueues["game_accounts"] = [
      { data: [{ game_id: "orion" }], error: null },
    ];
    const catalog = await getChatCatalog();
    expect(catalog.games).toEqual([{ id: "orion", name: "Orion Stars" }]);
    expect(catalog.methods).toEqual([
      { id: "cashapp", name: "Cash App", brand_color: "#00d54b" },
    ]);
    expect(catalog.ownedGameIds).toEqual(["orion"]);
  });

  it("payment pick sends the player's method message + the admin-style payment card", async () => {
    serviceQueues["players"] = [{ data: { is_blocked: false }, error: null }];
    // methods catalog is cached from the previous test (60s TTL)
    serviceQueues["chat_messages"] = [
      { data: [], error: null }, // recent-request dedupe lookup
      { data: { id: "card-1" }, error: null }, // payment_card insert
    ];
    sessionQueues["chat_messages"] = [{ data: null, error: null }];
    serviceQueues["promotion_recipients"] = [{ data: null, error: null }];
    serviceQueues["notifications"] = [{ data: null, error: null }];

    const res = await pickComposerMethod("cashapp");
    expect(res).toEqual({ ok: true });

    const playerMsg = inserts.find(
      (i) => i.scope === "session" && i.table === "chat_messages",
    );
    expect(playerMsg?.row).toMatchObject({
      sender: "player",
      kind: "text",
      body: { text: "I want to pay with Cash App" },
      is_read_by_admin: false,
    });
    const card = inserts.find(
      (i) => i.scope === "service" && i.row["kind"] === "payment_card",
    );
    expect(card?.row).toMatchObject({
      sender: "system",
      body: {
        payment_method_id: "cashapp",
        snapshot: { name: "Cash App", handle: "$playvault" },
      },
    });
    expect(
      inserts.some((i) => i.table === "notifications"),
    ).toBe(true);
  });

  it("blocked player game pick stops before delivery", async () => {
    serviceQueues["players"] = [{ data: { is_blocked: true }, error: null }];
    const res = await pickComposerGame("orion");
    expect(res.ok).toBe(false);
    expect(inserts).toHaveLength(0);
  });
});
