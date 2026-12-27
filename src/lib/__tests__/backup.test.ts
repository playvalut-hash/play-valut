import { describe, expect, it } from "vitest";

import {
  backupSecretOk,
  buildBackupBundle,
  type BackupClient,
} from "../backup";

describe("backupSecretOk (fail closed)", () => {
  it("rejects when env secret is missing, even with a header", () => {
    expect(backupSecretOk("anything", undefined)).toBe(false);
    expect(backupSecretOk("anything", "")).toBe(false);
  });
  it("rejects missing or wrong header", () => {
    expect(backupSecretOk(null, "s3cret")).toBe(false);
    expect(backupSecretOk("wrong", "s3cret")).toBe(false);
  });
  it("accepts the exact secret", () => {
    expect(backupSecretOk("s3cret", "s3cret")).toBe(true);
  });
});

function mockClient(tables: Record<string, Record<string, unknown>[]>) {
  const calls: Array<{ table: string; since?: string }> = [];
  const client: BackupClient = {
    from(table: string) {
      return {
        select() {
          let since: string | undefined;
          const q = {
            gte(_c: string, v: string) {
              since = v;
              return q;
            },
            order() {
              return q;
            },
            range(from: number, to: number) {
              calls.push({ table, since });
              const rows = (tables[table] ?? []).filter(
                (r) =>
                  !since ||
                  String(r.created_at ?? "") >= since,
              );
              return Promise.resolve({
                data: rows.slice(from, to + 1),
                error: null,
              });
            },
            then: undefined as never,
          };
          return q as never;
        },
      };
    },
    storage: {
      from() {
        return {
          createSignedUrls: (paths: string[]) =>
            Promise.resolve({
              data: paths.map((p) => ({
                path: p,
                signedUrl: `https://signed.example/${p}`,
              })),
              error: null,
            }),
        };
      },
    },
  };
  return { client, calls };
}

describe("buildBackupBundle", () => {
  it("exports all customers/accounts and only 10 days of chat with name+email", async () => {
    const now = new Date("2026-12-26T12:00:00Z");
    const { client } = mockClient({
      players: [
        { id: "p1", display_name: "Bilal", email: "bilal@gmail.com", created_at: "2026-10-01T00:00:00Z" },
        { id: "p2", display_name: "Guest", email: null, created_at: "2026-12-25T00:00:00Z" },
      ],
      game_accounts: [
        { id: "a1", player_id: "p1", game_id: "juwa", username: "bilaOS2", password_enc: "ENC", created_at: "2026-10-02T00:00:00Z" },
      ],
      chat_messages: [
        { id: "m-old", player_id: "p1", sender: "player", kind: "text", body: { text: "old" }, created_at: "2026-12-01T00:00:00Z" },
        { id: "m-new", player_id: "p1", sender: "player", kind: "shot", body: { screenshot_path: "p1/shot.png" }, created_at: "2026-12-25T00:00:00Z" },
      ],
      deposits: [
        { id: "d1", player_id: "p1", amount: 20, screenshot_path: "p1/dep.png", created_at: "2026-12-24T00:00:00Z" },
      ],
    });

    const bundle = await buildBackupBundle(client, now);

    expect(bundle.format).toBe("playvault-backup-v1");
    expect(bundle.window_days).toBe(10);
    expect(bundle.players).toHaveLength(2);
    expect(bundle.players[0].email).toBe("bilal@gmail.com");
    expect(bundle.game_accounts[0].password_enc).toBe("ENC");
    // 10-day window: old chat excluded, recent kept with customer joined.
    expect(bundle.chat_messages).toHaveLength(1);
    expect(bundle.chat_messages[0].player_name).toBe("Bilal");
    expect(bundle.chat_messages[0].player_email).toBe("bilal@gmail.com");
    expect(bundle.deposits[0].player_email).toBe("bilal@gmail.com");
    // Screenshots from chat + deposits, with signed URLs.
    expect(bundle.screenshots.map((s) => s.path).sort()).toEqual([
      "p1/dep.png",
      "p1/shot.png",
    ]);
    expect(bundle.screenshots[0].signed_url).toContain("https://signed.example/");
    expect(bundle.counts.players).toBe(2);
  });
});
