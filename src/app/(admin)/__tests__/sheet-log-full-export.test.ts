import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Audit M14: getSheetLog used to stop at .limit(2000) with no sign
 * anything was missing. It must page through every row, and chunk
 * lookups so a large export cannot blow past PostgREST URL limits
 * with one giant IN list. Since migration 0034 the source is the
 * account_events log (created + deleted); the game_accounts path is
 * the pre-migration fallback.
 */

import { ADMIN_ROW, getUser, session } from "./mocks";

const queues: Record<string, unknown[]> = {};
const calls: { table: string; method: string }[] = [];

function pop(table: string) {
  const q = queues[table] ?? [];
  return q.length > 0 ? q.shift() : { data: [], error: null };
}

function chain(table: string, result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "range", "in", "single", "maybeSingle", "gte", "or"]) {
    q[m] = () => {
      calls.push({ table, method: m });
      return q;
    };
  }
  q.then = (resolve: (v: unknown) => void) => resolve(result);
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ auth: { getUser } }),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      if (table === "admin_users") {
        return chain(table, { data: ADMIN_ROW, error: null });
      }
      return chain(table, pop(table));
    },
  }),
}));

import { getSheetLog } from "../_actions";

function accountRow(i: number, playerId: string) {
  return {
    id: `a-${i}`,
    username: `u${i}`,
    player_id: playerId,
    game_id: "g1",
    status: "active",
    created_at: "2026-01-01T00:00:00Z",
  };
}

describe("getSheetLog full export (audit M14)", () => {
  beforeEach(() => {
    getUser.mockReset();
    session("admin-1");
    for (const k of Object.keys(queues)) delete queues[k];
    calls.length = 0;
  });

  it("pages past 1,000 event rows instead of truncating", async () => {
    const eventRow = (i: number) => ({
      id: `e-${i}`,
      player_name: "P One",
      player_email: null,
      game_id: "g1",
      game_name: "Juwa",
      username: `u${i}`,
      event: i === 1001 ? "deleted" : "created",
      created_at: "2026-01-01T00:00:00Z",
    });
    const page1 = Array.from({ length: 1000 }, (_, i) => eventRow(i));
    const page2 = [eventRow(1000), eventRow(1001)];
    queues["account_events"] = [
      { data: page1, error: null },
      { data: page2, error: null },
    ];
    queues["game_accounts"] = [
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
    ];
    const rows = await getSheetLog();
    expect(rows).toHaveLength(1002);
    expect(rows[1001].username).toBe("u1001");
    expect(rows[1001].event).toBe("deleted");
    expect(rows[1001].status).toBe("deleted");
    expect(
      calls.filter((c) => c.table === "account_events" && c.method === "range")
        .length,
    ).toBe(2);
  });

  it("chunks player lookups past 500 ids (pre-0034 fallback)", async () => {
    queues["account_events"] = [
      { data: null, error: { message: "relation does not exist" } },
    ];
    const players = Array.from({ length: 600 }, (_, i) => `p${i}`);
    queues["game_accounts"] = [
      {
        data: players.map((pid, i) => accountRow(i, pid)),
        error: null,
      },
    ];
    queues["players"] = [
      { data: [], error: null },
      { data: [], error: null },
    ];
    queues["games"] = [{ data: [{ id: "g1", name: "Juwa" }], error: null }];
    await getSheetLog();
    expect(
      calls.filter((c) => c.table === "players" && c.method === "in").length,
    ).toBe(2);
  });
});
