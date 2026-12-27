import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ROW, chainable, getUser, session } from "./mocks";

const queues: Record<string, unknown[]> = {};
const filters: Array<[string, string, unknown]> = [];

function recordingChain(result: unknown) {
  const q = chainable(result) as Record<string, unknown>;
  q.eq = (column: string, value: unknown) => {
    filters.push(["eq", column, value]);
    return q;
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ auth: { getUser } }),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      if (table === "admin_users") {
        return chainable({ data: ADMIN_ROW, error: null });
      }
      const result = queues[table]?.shift() ?? { data: [], error: null };
      return recordingChain(result);
    },
  }),
}));

import { getUnreadMessageCount } from "../_actions";

describe("getUnreadMessageCount", () => {
  beforeEach(() => {
    getUser.mockReset();
    session("admin-1");
    queues.chat_messages = [];
    filters.length = 0;
  });

  it("returns the exact unread player-message count for the Inbox badge", async () => {
    queues.chat_messages = [{ count: 24, error: null }];
    await expect(getUnreadMessageCount()).resolves.toBe(24);
    expect(filters).toContainEqual(["eq", "sender", "player"]);
    expect(filters).toContainEqual(["eq", "is_read_by_admin", false]);
  });

  it("returns zero when the count is empty", async () => {
    queues.chat_messages = [{ count: null, error: null }];
    await expect(getUnreadMessageCount()).resolves.toBe(0);
  });
});
