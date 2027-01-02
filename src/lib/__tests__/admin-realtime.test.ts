import { describe, expect, it, vi } from "vitest";

import {
  appendRealtimeMessage,
  createSingleFlight,
  patchOverviewForRealtime,
  realtimeRowToAdminMessage,
} from "../admin-realtime";

const row = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  player_id: "p1",
  sender: "player",
  kind: "text",
  body: { text: "Hi" },
  created_at: "2026-12-26T23:06:00.000Z",
  is_read_by_player: true,
  is_read_by_admin: false,
  ...over,
});

describe("realtimeRowToAdminMessage", () => {
  it("converts a player text row for instant thread display", () => {
    const msg = realtimeRowToAdminMessage(row());
    expect(msg?.text).toBe("Hi");
    expect(msg?.sender).toBe("player");
    expect(msg?.playerId).toBe("p1");
  });

  it("returns null for kinds needing server resolution", () => {
    expect(realtimeRowToAdminMessage(row({ kind: "account" }))).toBeNull();
    expect(realtimeRowToAdminMessage(row({ kind: "shot" }))).toBeNull();
  });

  it("never surfaces player-only rows to admin", () => {
    expect(
      realtimeRowToAdminMessage(row({ kind: "player_note", sender: "system" })),
    ).toBeNull();
    expect(
      realtimeRowToAdminMessage(
        row({
          sender: "system",
          body: {
            text: "You already have a Juwa 777 account right here in our chat",
          },
        }),
      ),
    ).toBeNull();
  });
});

describe("appendRealtimeMessage", () => {
  it("appends in order and dedupes by id", () => {
    const a = realtimeRowToAdminMessage(row())!;
    const b = realtimeRowToAdminMessage(
      row({ id: "m2", body: { text: "Game" }, created_at: "2026-12-26T23:06:05.000Z" }),
    )!;
    const thread = appendRealtimeMessage([a], b);
    expect(thread.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(appendRealtimeMessage(thread, b)).toBe(thread);
  });
});

describe("patchOverviewForRealtime", () => {
  const overview = [
    {
      id: "p2",
      createdAt: "2026-12-20T00:00:00.000Z",
      lastMessageAt: "2026-12-26T22:00:00.000Z",
      lastPreview: "old",
      unreadCount: 0,
    },
    {
      id: "p1",
      createdAt: "2026-12-20T00:00:00.000Z",
      lastMessageAt: "2026-12-26T21:00:00.000Z",
      lastPreview: "older",
      unreadCount: 2,
    },
  ];

  it("updates preview/time, bumps unread, and rises to top", () => {
    const next = patchOverviewForRealtime(overview, row(), null);
    expect(next[0].id).toBe("p1");
    expect(next[0].lastPreview).toBe("Hi");
    expect(next[0].unreadCount).toBe(3);
  });

  it("does not bump unread for the open chat", () => {
    const next = patchOverviewForRealtime(overview, row(), "p1");
    expect(next.find((p) => p.id === "p1")?.unreadCount).toBe(2);
  });

  it("a promotion message never bumps the inbox row (2027-01-02)", () => {
    const next = patchOverviewForRealtime(
      overview,
      row({
        sender: "admin",
        body: { text: "120% Bonus", promo_id: "promo-1" },
        created_at: "2027-01-02T12:00:00.000Z",
      }),
      null,
    );
    // Same array: no reorder, no preview/time change, no unread.
    expect(next).toBe(overview);
    expect(next[0].id).toBe("p2");
  });

  it("ignores unknown players and player-only rows", () => {
    expect(patchOverviewForRealtime(overview, row({ player_id: "px" }), null)).toBe(
      overview,
    );
    expect(
      patchOverviewForRealtime(overview, row({ kind: "player_note" }), null),
    ).toBe(overview);
  });
});

describe("createSingleFlight", () => {
  it("never starves: slow runs queue exactly one trailing run", async () => {
    let release: (() => void) | null = null;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const refresh = createSingleFlight(run);
    void refresh();
    // Poll ticks while the first (slow) run is still in flight.
    void refresh();
    void refresh();
    void refresh();
    expect(run).toHaveBeenCalledTimes(1);
    release!();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    release!();
    await new Promise((r) => setTimeout(r, 10));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("runs again after completion", async () => {
    const run = vi.fn(async () => {});
    const refresh = createSingleFlight(run);
    await refresh();
    await refresh();
    expect(run).toHaveBeenCalledTimes(2);
  });
});
