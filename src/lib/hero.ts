/**
 * Player-home hero config (2026-12-28, jackpotslots-style):
 * top promo ticker, rotating headline, bottom offers ticker and
 * the hero sound. Stored as ONE jsonb column (branding.hero_config,
 * migration 0048) so admin edits are a single save and the player
 * home needs no extra query — it rides the cached branding row.
 *
 * Every list is admin-editable with add-more (unlimited rows in the
 * editor, capped here for sanity) and the text renders EXACTLY as
 * typed. Empty/missing/malformed config falls back to the built-in
 * defaults below, so the hero looks right before migration 0048
 * runs and can never crash the home page.
 */

export interface HeroConfig {
  /** Top horizontal promo ticker items, exact text. */
  ticker: string[];
  /** Rotating hero headline variations, exact text. The last word
   *  renders in the accent colour, screenshot-style. */
  headlines: string[];
  /** Bottom moving offers/winners ticker items, exact text. */
  bottom: string[];
  /** Hero music track id (one of HERO_SOUNDS). */
  sound: string;
  /** True = player starts muted (admin default). The player can
   *  always unmute with the speaker button; browsers block sound
   *  before a tap anyway, so muted-by-default is the honest start. */
  mutedDefault: boolean;
  /** Background music volume 0-100 (admin default). Player can
   *  adjust their own with the ticker slider; saved choice wins. */
  volume: number;
}

/** The 5 looping background-MUSIC tracks admin can pick — casino
 *  lobby music like a game opening, generated live in
 *  hero-music.ts (no audio files, no copyrighted game music).
 *  The config field stays named `sound` for DB compatibility;
 *  old one-shot ids (coin/sparkle/…) resolve onto tracks. */
export const HERO_SOUNDS = [
  { id: "casino-lounge", label: "Casino Lounge" },
  { id: "neon-slots", label: "Neon Slots" },
  { id: "jackpot-jazz", label: "Jackpot Jazz" },
  { id: "royal-vegas", label: "Royal Vegas" },
  { id: "midnight-fortune", label: "Midnight Fortune" },
] as const;

const LEGACY_SOUND_IDS: Record<string, string> = {
  coin: "casino-lounge",
  sparkle: "neon-slots",
  magic: "jackpot-jazz",
  chime: "royal-vegas",
  bell: "midnight-fortune",
};

export function isHeroSoundId(id: unknown): id is string {
  return HERO_SOUNDS.some((s) => s.id === id);
}

/** Saved track id, resolving legacy one-shot sound ids. */
export function normalizeHeroSoundId(id: unknown): string {
  if (isHeroSoundId(id)) return id;
  if (typeof id === "string" && LEGACY_SOUND_IDS[id]) return LEGACY_SOUND_IDS[id];
  return "casino-lounge";
}

export const DEFAULT_HERO: HeroConfig = {
  ticker: [
    "🎁 Amazing signup bonus on your first deposit!",
    "🔥 Sign up now to claim your exclusive bonus!",
    "💎 Limited time offer — don't miss out!",
    "🎰 Daily free spins for every player!",
  ],
  headlines: [
    "Non-stop Thrills!",
    "Play Like A Legend!",
    "Win Big Tonight!",
    "Your Game Awaits!",
    "Feel The Jackpot!",
  ],
  bottom: [
    "🏆 New players get a welcome bonus",
    "🎁 Daily free spins — 3 every day",
    "⚡ Fast deposits, instant game logins",
    "💬 24/7 live support, replies in minutes",
  ],
  sound: "casino-lounge",
  mutedDefault: true,
  // 70 = clearly audible lobby music (2026-12-28: old fixed gain
  // was far too quiet). Admin slider + player slider adjust it.
  volume: 70,
};

/** Clamp any saved/admin volume into 0-100, default when junk. */
export function normalizeHeroVolume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_HERO.volume;
  }
  return Math.min(100, Math.max(0, Math.round(value)));
}

const MAX_ITEMS = 50;
const MAX_TEXT = 200;

function cleanList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const items = value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.slice(0, MAX_TEXT))
    .filter((v) => v.trim().length > 0)
    .slice(0, MAX_ITEMS);
  return items.length > 0 ? items : [...fallback];
}

/** Normalize whatever is in the DB (null pre-migration, partial or
 *  malformed jsonb) into a complete, safe HeroConfig. */
export function normalizeHeroConfig(value: unknown): HeroConfig {
  if (!value || typeof value !== "object") return structuredClone(DEFAULT_HERO);
  const row = value as Record<string, unknown>;
  return {
    ticker: cleanList(row.ticker, DEFAULT_HERO.ticker),
    headlines: cleanList(row.headlines, DEFAULT_HERO.headlines),
    bottom: cleanList(row.bottom, DEFAULT_HERO.bottom),
    sound: normalizeHeroSoundId(row.sound),
    mutedDefault:
      typeof row.mutedDefault === "boolean"
        ? row.mutedDefault
        : DEFAULT_HERO.mutedDefault,
    volume: normalizeHeroVolume(row.volume),
  };
}

/** Validate an admin save. Returns the clean config or a plain
 *  error for the Save button (never a silent failure). */
export function validateHeroConfig(
  input: unknown,
): { ok: true; config: HeroConfig } | { ok: false; error: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Check the hero settings and try again" };
  }
  const row = input as Record<string, unknown>;
  for (const [key, label] of [
    ["ticker", "promo ticker"],
    ["headlines", "headline"],
    ["bottom", "bottom ticker"],
  ] as const) {
    const list = row[key];
    if (!Array.isArray(list)) {
      return { ok: false, error: `Check the ${label} lines and try again` };
    }
    if (list.length > MAX_ITEMS) {
      return { ok: false, error: `Too many ${label} lines (max ${MAX_ITEMS})` };
    }
    for (const item of list) {
      if (typeof item !== "string" || item.length > MAX_TEXT) {
        return {
          ok: false,
          error: `Each ${label} line must be ${MAX_TEXT} characters or less`,
        };
      }
    }
    if (!list.some((v) => typeof v === "string" && v.trim().length > 0)) {
      return { ok: false, error: `Add at least one ${label} line` };
    }
  }
  if (!isHeroSoundId(row.sound)) {
    return { ok: false, error: "Pick a music track from the list" };
  }
  if (
    row.volume !== undefined &&
    (typeof row.volume !== "number" ||
      !Number.isFinite(row.volume) ||
      row.volume < 0 ||
      row.volume > 100)
  ) {
    return { ok: false, error: "Music volume must be between 0 and 100" };
  }
  return {
    ok: true,
    config: {
      ticker: cleanList(row.ticker, DEFAULT_HERO.ticker),
      headlines: cleanList(row.headlines, DEFAULT_HERO.headlines),
      bottom: cleanList(row.bottom, DEFAULT_HERO.bottom),
      sound: row.sound,
      mutedDefault: row.mutedDefault !== false,
      volume: normalizeHeroVolume(row.volume),
    },
  };
}

/** Split a headline into [plain, accent]: the last word carries the
 *  accent colour, like "Non-stop Thrills!" in the reference. */
export function splitHeadline(text: string): [string, string] {
  const trimmed = text.trim();
  const idx = trimmed.lastIndexOf(" ");
  if (idx <= 0) return ["", trimmed];
  return [trimmed.slice(0, idx + 1), trimmed.slice(idx + 1)];
}
