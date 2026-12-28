
/**
 * Pure, unit-testable helpers. No DOM, no Next.js, no Supabase —
 * safe to import anywhere (client, server, tests).
 */

/** Display name in Title Case: "ROSE KELLEY" / "rose kelley" ->
 *  "Rose Kelley" (first letter capital, rest small, 2026-12-28).
 *  Guest codes keep their shape after the dash: "Guest-cd77". */
export function titleCaseName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Join truthy class names. */
export function cn(
  ...classes: Array<string | false | null | undefined>
): string {
  return classes.filter(Boolean).join(" ");
}

/* ── Tags (PRD §3.7, Change 23) ─────────────────────────────────────────── */

/** Normalize a player tag: lowercase, trimmed, single-spaced. */
/**
 * Escapes a user string for use inside a Postgres LIKE/ILIKE pattern
 * (v2 Phase 1, audit H2): without this, a search for "100%" would match
 * every name, and "_" would match any single character.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

export function normalizeTag(tag: string): string {
  return tag.toLowerCase().trim().replace(/\s+/g, " ");
}

/* ── Bonus line (PRD R3 / R4, Changes 17, 21, 23) ────────────────────────── */

export type BonusSource = "tile" | "card" | "sheet";

export interface BonusGame {
  signupBonusPct: number;
  reloadBonusPct: number;
}

export interface BonusLineOpts {
  /**
   * Rendered on the main game tile? R4: bonus % shows ONLY on main tiles —
   * never on account rows/cards/sheets.
   */
  onTile?: boolean;
  /** Player carries the "paid" tag (compare with normalizeTag output). */
  isPaid?: boolean;
  /** The player's account for this game is Active (vs Creating). */
  isActive?: boolean;
}

function formatSignup(game: BonusGame): string {
  return `Signup +${game.signupBonusPct}%`;
}

export function formatReload(game: BonusGame): string {
  return `Reload +${game.reloadBonusPct}%`;
}

/**
 * The signup bonus line for a main game tile.
 *
 * Returns `null` when:
 *  - not rendered on the main tile (R4 — account cards never show bonuses), or
 *  - the player is tagged "Paid" AND the account is Active
 *    (R3 — signup bonus hidden everywhere for that account; only reload shows).
 */
export function bonusLine(
  game: BonusGame,
  opts: BonusLineOpts = {},
): string | null {
  const { onTile = true, isPaid = false, isActive = false } = opts;
  if (!onTile) return null;
  if (isPaid && isActive) return null;
  return formatSignup(game);
}

/** Full tile bonus text: "Signup +X% · Reload +Y%" (or just the reload part when R3 hides signup). */
export function tileBonusText(
  game: BonusGame,
  opts: BonusLineOpts = {},
): string {
  const signup = bonusLine(game, opts);
  return signup ? `${signup} · ${formatReload(game)}` : formatReload(game);
}

/* ── Username generation ──────────────────────────────────────────────────
 * User rule (2026-12-23): SHORT usernames, 4-8 chars total —
 *   player name letters (3-4, lowercase)
 * + game short form (2 uppercase: Orion Stars -> OS, Game Vault -> GV;
 *   one-word games take their first two letters: Juwa -> JU)
 * + digit(s) at the end (OS2, GV5).
 * e.g. Ahmed + Orion Stars -> "ahmeOS2", Bilal + Game Vault -> "bilaGV5".
 *
 * Uniqueness is the (game_id, username) index (migration 0016); inserts
 * MUST go through insertGameAccountWithUniqueUsername below, which
 * regenerates on unique-violation (23505). The short space collides far
 * more than the old prefix+6-digits scheme, so retries escalate the
 * digit count (1 -> 2 -> 3, trimming the name part) while staying
 * within 8 chars.
 */

/** 2-letter uppercase short form of a game name. */
export function gameShortForm(gameName: string): string {
  const words = gameName
    .split(/[^a-zA-Z]+/)
    .filter((w) => w.length > 0);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase().padEnd(2, "X");
  }
  return "GM";
}

/** First letters of the player's name (first name, then last name). */
function playerNamePart(playerName: string, maxLen: number): string {
  const letters = playerName.replace(/[^a-zA-Z]/g, "").toLowerCase();
  return (letters || "player").slice(0, maxLen);
}

function randomDigits(count: number): string {
  const values = new Uint32Array(count);
  crypto.getRandomValues(values);
  return Array.from(values, (v) => String(v % 10)).join("");
}

/**
 * Generate a short game username. `attempt` is the collision-retry
 * count from insertGameAccountWithUniqueUsername: later attempts use
 * more digits so a crowded name+game pair still finds a free slot.
 */
export function generateUsername(
  playerName: string,
  gameName: string,
  attempt = 0,
): string {
  const digits = attempt < 5 ? 1 : attempt < 8 ? 2 : 3;
  const nameLen = Math.min(4, 8 - 2 - digits);
  return `${playerNamePart(playerName, nameLen)}${gameShortForm(gameName)}${randomDigits(digits)}`;
}

export type GameAccountInsertOps = {
  /** One insert attempt. Returns the new row id, or the PostgREST code. */
  tryInsert: (username: string) => Promise<{
    id: string | null;
    errorCode: string | null;
  }>;
  /** Re-check for a (player_id, game_id) row after a failed insert. */
  findExisting: () => Promise<{
    id: string;
    status: "creating" | "active";
  } | null>;
};

/**
 * Insert a game account, regenerating the username on (game_id, username)
 * collisions (audit H6). Returns the new row, or the pre-existing row when
 * the failure was actually a (player_id, game_id) race, or null when the
 * insert cannot succeed (exhausted retries, or a non-unique error) — the
 * caller throws its own message in that case.
 */
export async function insertGameAccountWithUniqueUsername(
  playerName: string,
  gameName: string,
  ops: GameAccountInsertOps,
  maxAttempts = 10,
): Promise<
  | {
      id: string;
      status: "creating" | "active";
      created: boolean;
      username: string | null;
    }
  | null
> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const username = generateUsername(playerName, gameName, attempt);
    const { id, errorCode } = await ops.tryInsert(username);
    if (id) return { id, status: "creating", created: true, username };
    // Any failure: first check whether another request created this
    // player+game row meanwhile (the race the old code handled).
    const existing = await ops.findExisting();
    if (existing) return { ...existing, created: false, username: null };
    // A unique-violation with no such row means the USERNAME collided
    // with another player's account — regenerate and retry. Any other
    // error is real: stop and let the caller report it.
    if (errorCode !== "23505") return null;
  }
  return null;
}

/* ── Deposit amount validation (PRD §3.3) ───────────────────────────────── */

export const MIN_DEPOSIT = 1;
export const MAX_DEPOSIT = 5000;

// Plain check with the same messages (2026-12-27 speed): this
// module is imported by client chat/deposit, and the zod schema
// dragged ~28KB gzip into those bundles for three comparisons.
export const depositAmountSchema = {
  safeParse(amount: unknown):
    | { success: true; data: number }
    | { success: false; error: { issues: Array<{ message: string }> } } {
    if (typeof amount !== "number" || Number.isNaN(amount))
      return { success: false, error: { issues: [{ message: "Amount must be a number" }] } };
    if (amount < MIN_DEPOSIT)
      return { success: false, error: { issues: [{ message: `Minimum deposit is $${MIN_DEPOSIT}` }] } };
    if (amount > MAX_DEPOSIT)
      return { success: false, error: { issues: [{ message: `Maximum deposit is $${MAX_DEPOSIT.toLocaleString()}` }] } };
    return { success: true, data: amount };
  },
};

/**
 * Validate a deposit amount. Returns `null` when valid,
 * otherwise a human-readable error message.
 */
export function validateDepositAmount(amount: unknown): string | null {
  const result = depositAmountSchema.safeParse(amount);
  if (result.success) return null;
  return result.error.issues[0]?.message ?? "Invalid amount";
}
