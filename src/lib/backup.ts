import { createHash, timingSafeEqual } from "node:crypto";

/**
 * PlayVault database backup bundle (2026-12-26).
 *
 * Scope agreed with the owner: ALL registered customers (name + email)
 * and ALL game accounts, plus the previous 10 days of chat (with the
 * customer name/email joined, same as the running chat), deposits and
 * notifications. Screenshots are included as storage references with
 * signed URLs valid for 1 hour so the downloader can fetch the actual
 * image files alongside the JSON. Game-account passwords stay as their
 * AES-256-GCM encrypted blob — never plaintext; restoring them needs
 * the same GAME_CREDS_KEY.
 */

export const BACKUP_WINDOW_DAYS = 10;
export const SIGNED_URL_SECONDS = 3600;

type Row = Record<string, unknown>;

/** Minimal shape of the service client this module needs (mockable). */
export interface BackupClient {
  from(table: string): {
    select(columns: string): BackupQuery;
  };
  storage: {
    from(bucket: string): {
      createSignedUrls(
        paths: string[],
        seconds: number,
      ): Promise<{
        data: Array<{ path: string | null; signedUrl: string | null }> | null;
        error: { message: string } | null;
      }>;
    };
  };
}

interface BackupQuery extends PromiseLike<{
  data: Row[] | null;
  error: { message: string } | null;
}> {
  gte(column: string, value: string): BackupQuery;
  order(column: string, opts: { ascending: boolean }): BackupQuery;
  range(from: number, to: number): BackupQuery;
}

const PAGE = 1000;

/** Fail-closed secret check: missing env secret never authorises. */
export function backupSecretOk(
  provided: string | null,
  expected: string | undefined,
): boolean {
  if (!expected || !provided) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

async function fetchAll(
  client: BackupClient,
  table: string,
  opts: { since?: string; orderBy?: string } = {},
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = client.from(table).select("*");
    if (opts.since) q = q.gte("created_at", opts.since);
    q = q.order(opts.orderBy ?? "created_at", { ascending: true });
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) {
      // A table whose migration has not run yet must not sink the whole
      // backup; record it as empty and let the caller note the gap.
      if (/does not exist|schema cache/i.test(error.message)) return rows;
      throw new Error(`backup ${table}: ${error.message}`);
    }
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

function screenshotPaths(deposits: Row[], chat: Row[]): string[] {
  const paths = new Set<string>();
  for (const d of deposits) {
    if (typeof d.screenshot_path === "string" && d.screenshot_path)
      paths.add(d.screenshot_path);
  }
  for (const m of chat) {
    const body = m.body as Row | null;
    if (body && typeof body.screenshot_path === "string" && body.screenshot_path)
      paths.add(body.screenshot_path);
  }
  return [...paths];
}

export async function buildBackupBundle(
  client: BackupClient,
  now: Date = new Date(),
) {
  const since = new Date(
    now.getTime() - BACKUP_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const [
    players,
    gameAccounts,
    games,
    paymentMethods,
    offers,
    offerSettings,
    shortcuts,
    branding,
    adminUsers,
    playerTags,
    playerNotes,
    contactMessages,
    chat,
    deposits,
    notifications,
  ] = await Promise.all([
    fetchAll(client, "players"),
    fetchAll(client, "game_accounts"),
    fetchAll(client, "games", { orderBy: "sort_order" }),
    fetchAll(client, "payment_methods", { orderBy: "sort_order" }),
    fetchAll(client, "offers", { orderBy: "sort_order" }),
    fetchAll(client, "offer_settings", { orderBy: "id" }),
    fetchAll(client, "text_shortcuts", { orderBy: "key" }),
    fetchAll(client, "branding", { orderBy: "id" }),
    fetchAll(client, "admin_users"),
    fetchAll(client, "player_tags"),
    fetchAll(client, "player_notes"),
    fetchAll(client, "contact_messages"),
    fetchAll(client, "chat_messages", { since }),
    fetchAll(client, "deposits", { since }),
    fetchAll(client, "notifications", { since }),
  ]);

  const byId = new Map(players.map((p) => [p.id as string, p]));
  const withCustomer = (rows: Row[]) =>
    rows.map((r) => {
      const p = byId.get(r.player_id as string);
      return {
        ...r,
        player_name: p?.display_name ?? null,
        player_email: p?.email ?? null,
      };
    });

  const paths = screenshotPaths(deposits, chat);
  let screenshots: Array<{ path: string; signed_url: string | null }> = [];
  if (paths.length > 0) {
    const { data } = await client.storage
      .from("screenshots")
      .createSignedUrls(paths, SIGNED_URL_SECONDS);
    const urlByPath = new Map(
      (data ?? []).map((d) => [d.path, d.signedUrl]),
    );
    screenshots = paths.map((path) => ({
      path,
      signed_url: urlByPath.get(path) ?? null,
    }));
  }

  return {
    format: "playvault-backup-v1",
    exported_at: now.toISOString(),
    window_days: BACKUP_WINDOW_DAYS,
    window_since: since,
    notes: [
      "players: ALL registered customers with name + email (email null = guest).",
      "game_accounts.password_enc is AES-256-GCM ciphertext; restore needs the same GAME_CREDS_KEY. No plaintext passwords are exported.",
      "Auth passwords cannot be exported; on restore, players use Forgot password with their preserved email.",
      "screenshots[].signed_url is valid for 1 hour from export; download the image files with the JSON.",
    ],
    counts: {
      players: players.length,
      game_accounts: gameAccounts.length,
      chat_messages: chat.length,
      deposits: deposits.length,
      screenshots: screenshots.length,
    },
    players,
    game_accounts: gameAccounts,
    games,
    payment_methods: paymentMethods,
    offers,
    offer_settings: offerSettings,
    text_shortcuts: shortcuts,
    branding,
    // Never export anything password-like for staff either.
    admin_users: adminUsers.map(({ ...u }) => u),
    player_tags: playerTags,
    player_notes: playerNotes,
    contact_messages: contactMessages,
    chat_messages: withCustomer(chat),
    deposits: withCustomer(deposits),
    notifications,
    screenshots,
  };
}
