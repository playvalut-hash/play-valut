import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Audit H7 + clear-history rule (2026-12-27): clearing history deletes
 * EVERYTHING except the player account — chat, game accounts, deposits
 * and their screenshots immediately, notifications, promotion history,
 * tags and notes. Retention rule (2027-01-02): referenced payment
 * screenshots and chat images are kept forever until an admin
 * clears/deletes the player — manual storage cleanup removes ONLY
 * orphaned objects no deposit row or chat message references.
 * The service stub serves per-table result queues so each query in a
 * flow gets its own canned answer, and records deletes + storage
 * removals.
 */

import { ADMIN_ROW, getUser, session } from "./mocks";

const METHODS = [
  "select",
  "eq",
  "neq",
  "in",
  "order",
  "limit",
  "gt",
  "gte",
  "lt",
  "lte",
  "single",
  "maybeSingle",
  "or",
  "range",
  "not",
  "delete",
  "update",
];

function recording(
  result: unknown,
  calls: Record<string, unknown[][]>,
  table?: string,
) {
  const q: Record<string, unknown> = {};
  for (const m of METHODS) {
    q[m] = (...args: unknown[]) => {
      (calls[m] ??= []).push(args);
      if (table) tableCalls.push({ table, method: m, args });
      return q;
    };
  }
  q.then = (resolve: (v: unknown) => void) => resolve(result);
  return q;
}

// Per-test queues: each from() call pops the next canned result for its
// table, so multi-query flows (sweep -> update -> orphan scan) are exact.
let chatQueue: unknown[] = [];
let depositsQueue: unknown[] = [];
let notifQueue: unknown[] = [];
let gameQueue: unknown[] = [];
const tableCalls: { table: string; method: string; args: unknown[] }[] = [];
const removedPaths: string[][] = [];
const depositsUpdates: { update: unknown[][]; in: unknown[][] }[] = [];
let listPages: { name: string }[][] = [];

function pop(queue: unknown[]) {
  return queue.length > 0 ? queue.shift() : { data: [], error: null };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ auth: { getUser } }),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    auth: { admin: { deleteUser: async () => ({ error: null }) } },
    from: (table: string) => {
      if (table === "admin_users") {
        return recording({ data: ADMIN_ROW, error: null }, {}, table);
      }
      if (table === "chat_messages") {
        return recording(pop(chatQueue), {}, table);
      }
      if (table === "deposits") {
        const calls: Record<string, unknown[][]> = {};
        const q = recording(pop(depositsQueue), calls, table);
        // Deposit updates (nulling references) are observed, not queued.
        const origUpdate = q["update"] as (...a: unknown[]) => unknown;
        q["update"] = (...args: unknown[]) => {
          depositsUpdates.push({ update: [args], in: [] });
          return origUpdate(...args);
        };
        const origIn = q["in"] as (...a: unknown[]) => unknown;
        q["in"] = (...args: unknown[]) => {
          const last = depositsUpdates[depositsUpdates.length - 1];
          if (last) last.in.push(args);
          return origIn(...args);
        };
        return q;
      }
      if (table === "notifications") {
        return recording(pop(notifQueue), {}, table);
      }
      if (table === "game_accounts") {
        return recording(pop(gameQueue), {}, table);
      }
      return recording({ data: [], error: null }, {}, table);
    },
    storage: {
      from: () => ({
        list: async () => {
          const page = listPages.length > 0 ? listPages.shift()! : [];
          return { data: page, error: null };
        },
        remove: async (paths: string[]) => {
          removedPaths.push(paths);
          return { data: [], error: null };
        },
      }),
    },
  }),
}));

import {
  clearPlayerChat,
  deletePlayer,
  runStorageCleanup,
} from "../_actions";

const PLAYER = "11111111-1111-4111-8111-111111111111";

describe("clearPlayerChat — clear everything except the player account", () => {
  beforeEach(() => {
    getUser.mockReset();
    session("admin-1");
    chatQueue = [];
    depositsQueue = [];
    notifQueue = [];
    gameQueue = [];
    tableCalls.length = 0;
    removedPaths.length = 0;
    depositsUpdates.length = 0;
    listPages = [];
  });

  it("full clear deletes chat, game accounts, deposits, screenshots, tags, notes", async () => {
    chatQueue = [
      {
        data: [
          { body: { screenshot_path: "p1/dep.png" } },
          { body: { screenshot_path: "p1/chat.png" } },
        ],
        error: null,
      },
      { data: [], error: null }, // chat row delete
    ];
    depositsQueue = [
      // deposit screenshot paths (one only on the deposit row)
      {
        data: [
          { screenshot_path: "p1/dep.png" },
          { screenshot_path: "p1/deposit-only.png" },
        ],
        error: null,
      },
      { data: [], error: null }, // deposit row delete
    ];
    await clearPlayerChat("admin-1", PLAYER);
    const deletedTables = tableCalls
      .filter((c) => c.method === "delete")
      .map((c) => c.table);
    expect(deletedTables).toEqual([
      "chat_messages",
      "game_accounts",
      "deposits",
      "notifications",
      "player_tags",
      "player_notes",
      "promotion_recipients",
    ]);
    // Every delete is scoped to this player; the player row itself
    // is never deleted.
    for (const table of deletedTables) {
      expect(
        tableCalls.some(
          (c) =>
            c.table === table &&
            c.method === "eq" &&
            c.args[0] === "player_id" &&
            c.args[1] === PLAYER,
        ),
      ).toBe(true);
    }
    expect(deletedTables).not.toContain("players");
    // Screenshots from BOTH sources go immediately; no reference
    // nulling — the deposit rows themselves are deleted.
    expect(removedPaths).toEqual([
      ["p1/dep.png", "p1/chat.png", "p1/deposit-only.png"],
    ]);
    expect(depositsUpdates).toHaveLength(0);
  });

  it("partial clear only deletes rows older than the cutoff", async () => {
    await clearPlayerChat("admin-1", PLAYER, 5);
    for (const table of [
      "chat_messages",
      "game_accounts",
      "deposits",
      "notifications",
      "player_tags",
      "player_notes",
      "promotion_recipients",
    ]) {
      expect(
        tableCalls.some((c) => c.table === table && c.method === "delete"),
      ).toBe(true);
      const lt = tableCalls.find(
        (c) => c.table === table && c.method === "lt",
      );
      expect(lt?.args[0]).toBe("created_at");
      const cutoffMs = Date.parse(lt?.args[1] as string);
      const expected = Date.now() - 5 * 24 * 60 * 60 * 1000;
      expect(Math.abs(cutoffMs - expected)).toBeLessThan(60_000);
    }
  });

  it("a failed core delete throws a plain error, never silent", async () => {
    gameQueue = [
      { data: [], error: null }, // deleted-events lookup
      { data: null, error: { message: "boom" } }, // game_accounts delete
    ];
    await expect(clearPlayerChat("admin-1", PLAYER)).rejects.toThrow(
      "Could not clear history",
    );
  });
});

describe("runStorageCleanup — orphans only, screenshots kept forever", () => {
  beforeEach(() => {
    getUser.mockReset();
    session("admin-1");
    chatQueue = [];
    depositsQueue = [];
    notifQueue = [];
    gameQueue = [];
    tableCalls.length = 0;
    removedPaths.length = 0;
    depositsUpdates.length = 0;
    listPages = [];
  });

  it("never deletes a referenced deposit/chat screenshot, however old", async () => {
    // Orphan scan references: deposit owns p1/dep.png, chat shot
    // owns p1/chat.png. Bucket also holds one unreferenced orphan.
    depositsQueue = [
      { data: [{ screenshot_path: "p1/dep.png" }], error: null },
    ];
    chatQueue = [
      { data: [{ body: { screenshot_path: "p1/chat.png" } }], error: null },
    ];
    listPages = [
      [{ name: "p1" }],
      [{ name: "dep.png" }, { name: "chat.png" }, { name: "orphan.png" }],
    ];
    const out = await runStorageCleanup("admin-1");
    expect(out).toEqual({ orphans: 1, capped: false });
    expect(removedPaths).toEqual([["p1/orphan.png"]]);
    // No deposit reference is ever nulled by cleanup.
    expect(depositsUpdates).toHaveLength(0);
  });

  it("nothing orphaned = nothing deleted", async () => {
    depositsQueue = [
      { data: [{ screenshot_path: "p1/dep.png" }], error: null },
    ];
    chatQueue = [{ data: [], error: null }];
    listPages = [[{ name: "p1" }], [{ name: "dep.png" }]];
    const out = await runStorageCleanup("admin-1");
    expect(out).toEqual({ orphans: 0, capped: false });
    expect(removedPaths).toEqual([]);
  });
});

describe("deletePlayer prefix cleanup (audit H7)", () => {
  beforeEach(() => {
    getUser.mockReset();
    session("admin-1");
    chatQueue = [];
    depositsQueue = [];
    notifQueue = [];
    gameQueue = [];
    tableCalls.length = 0;
    removedPaths.length = 0;
    depositsUpdates.length = 0;
    listPages = [[{ name: "a.png" }, { name: "b.png" }], []];
  });

  it("removes the player's whole screenshots prefix", async () => {
    await deletePlayer("admin-1", PLAYER);
    expect(removedPaths).toEqual([[`${PLAYER}/a.png`, `${PLAYER}/b.png`]]);
  });
});
