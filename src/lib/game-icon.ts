/**
 * Game icon resolution — the single rule for every surface that shows a
 * game image (player home tiles, admin library cards, manager form).
 *
 * A game has TWO icon slots:
 * - icon_path: the ORIGINAL artwork (seed/migration value). Never
 *   overwritten by uploads, so it is always the fallback.
 * - custom_icon_path: an admin-uploaded override. When set, it wins
 *   everywhere; when cleared (Remove), the original shows again.
 *
 * Either slot can hold three shapes, and all three resolve here:
 * - a full http(s) URL (remote artwork) → used as-is;
 * - a "/..." site-local path (self-hosted /icons/...) → used as-is;
 * - a bare storage path (an upload in the public game-icons bucket) →
 *   expanded to its public storage URL. Bare paths used to be handed to
 *   the player site raw, which rendered as a broken image — that is why
 *   an uploaded icon showed in admin but not on the player site.
 */

/**
 * Speed (2026-12-28): the old hotlinked "HD" originals still sit in
 * icon_path for some games (Juwa 2 measured 109KB from a third-party
 * host, into a 76px tile, three times on the home screen). Every one
 * of those files already ships locally as a 256px WebP in
 * /icons/games/, so map the known hotlinks to the local optimized
 * copy — same artwork, ~10x smaller, same origin/CDN, cached with
 * the site. Unknown remote URLs still pass through untouched.
 */
const LOCAL_ICON_BY_HOTLINK: Record<string, string> = {
  "hd-juwa.webp": "juwa",
  "hd-juwa2.webp": "juwa2",
  "hd-orionstars.webp": "orion",
  "hd-firekirin.webp": "fire",
  "hd-pandamaster.webp": "panda",
  "hd-spincity.webp": "spin",
  "hd-milkyway.webp": "milky",
  "hd-game_vault.webp": "vault",
  "hd-riversweeps.webp": "river",
  "hd-cashfrenzy.webp": "frenzy",
  "hd-lasvegassweeps.webp": "vegas",
  "hd-mafia.webp": "mafia",
  "hd-cash_machine.webp": "cashm",
  "hd-yolo.webp": "yolo",
  "hd-mrallinone.webp": "allin",
  "hd-vegas_roll.webp": "roll",
  "hd-megaspin.webp": "mega",
  "hd-ultrathunder.png": "thunder",
};

function localOptimizedIcon(raw: string): string | null {
  const file = raw.split("/").pop() ?? "";
  const slug = LOCAL_ICON_BY_HOTLINK[file];
  return slug && raw.includes("machinebreakershub.com")
    ? `/icons/games/${slug}.webp`
    : null;
}

export function resolveGameIconUrl(
  iconPath: string | null | undefined,
  customIconPath: string | null | undefined,
): string | null {
  const raw = customIconPath || iconPath;
  if (!raw) return null;
  if (/^https?:\/\//.test(raw)) return localOptimizedIcon(raw) ?? raw;
  if (raw.startsWith("/")) return raw;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/game-icons/${raw}`;
}
