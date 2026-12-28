/**
 * Site theme colour (user, 2026-12-27): the whole site accent is
 * yellow/gold today; the admin picks one professional colour in
 * Branding and every gold accent — buttons, highlights, links,
 * badges, sidebar active states, on BOTH the admin and player
 * sides — changes to it.
 *
 * Mechanism: the design tokens are CSS variables (--color-gold and
 * friends in globals.css). Applying a theme overrides those
 * variables on <html>, so every Tailwind gold utility follows with
 * no component changes. The stored value is the id
 * (branding.theme_color, migration 0044); unknown falls back forest.
 *
 * Each option: `main` = button/accent background, `light` = links
 * and light accents on the dark background, `ink` = text ON main.
 * Contrast checked: ink-on-main >= 5, light-on-dark >= 6.8.
 */

export interface ThemeColor {
  id: string;
  label: string;
  main: string;
  light: string;
  ink: string;
  /** Picker swatch (defaults to main; Forest shows its deep gradient). */
  swatch?: string;
}

export const THEME_COLORS: readonly ThemeColor[] = [
  { id: "gold", label: "Gold", main: "#d4af37", light: "#f0cd6a", ink: "#241a02" },
  { id: "blue", label: "Blue", main: "#2563eb", light: "#60a5fa", ink: "#ffffff" },
  { id: "teal", label: "Teal", main: "#0f766e", light: "#2dd4bf", ink: "#ffffff" },
  { id: "green", label: "Green", main: "#15803d", light: "#4ade80", ink: "#ffffff" },
  { id: "purple", label: "Purple", main: "#7c3aed", light: "#c084fc", ink: "#ffffff" },
  { id: "pink", label: "Pink", main: "#be185d", light: "#f472b6", ink: "#ffffff" },
  { id: "rose", label: "Rose", main: "#be123c", light: "#fb7185", ink: "#ffffff" },
  { id: "orange", label: "Orange", main: "#c2410c", light: "#fb923c", ink: "#ffffff" },
  { id: "slate", label: "Slate", main: "#475569", light: "#cbd5e1", ink: "#ffffff" },
  // Premium dark green (user, 2026-12-27, reference sidebar): deep
  // forest surfaces (#062B20 / #083829 / #0B3D2E) with a muted
  // emerald accent — matte and luxurious, no neon. Unlike the
  // accent-only options above, Forest also recolours the surface
  // tokens (see FOREST_SURFACE_VARS) on both sides. The chat bubble
  // colour stays independent, as with every theme.
  {
    id: "forest",
    label: "Forest",
    main: "#35b779",
    light: "#35b779",
    ink: "#041f17",
    swatch: "linear-gradient(135deg, #0b3d2e 0%, #083829 55%, #062b20 100%)",
  },
] as const;

/**
 * Surface tokens (backgrounds, panels, lines, text). Accent-only
 * themes keep the default navy surfaces; Forest swaps in the deep
 * green palette with translucent emerald panels. Every theme
 * returns the full set so switching away from Forest resets the
 * surfaces instead of leaving green behind.
 */
export const DEFAULT_SURFACE_VARS: Record<string, string> = {
  "--color-bg": "#0c1424",
  "--color-bg-2": "#111a2e",
  "--color-card": "#151a26",
  "--color-card-2": "#1b2231",
  "--color-line": "#232c3e",
  "--color-line-2": "#303c54",
  "--color-ink": "#eef2f7",
  "--color-ink-2": "#a7b2c3",
  "--color-ink-3": "#6d7a8f",
  "--color-chip": "#1c2434",
  "--color-navy": "#0b0e14",
  "--color-near-black": "#04060a",
  "--color-text-primary": "#eef2f7",
  "--color-text-secondary": "#a7b2c3",
  "--color-text-muted": "#6d7a8f",
  "--color-surface-card": "#151a26",
  "--color-surface-elevated": "#1b2231",
  "--color-surface-border": "#232c3e",
  "--color-surface-input": "#151a26",
  "--pv-body-gradient": "none",
};

export const FOREST_SURFACE_VARS: Record<string, string> = {
  "--color-bg": "#062b20",
  "--color-bg-2": "#083829",
  "--color-card": "rgba(11, 61, 46, 0.78)",
  "--color-card-2": "#0c4534",
  "--color-line": "rgba(53, 183, 121, 0.16)",
  "--color-line-2": "rgba(53, 183, 121, 0.3)",
  "--color-ink": "#eef7f1",
  "--color-ink-2": "#b7d3c2",
  "--color-ink-3": "#8fb3a0",
  "--color-chip": "rgba(11, 61, 46, 0.85)",
  "--color-navy": "#062b20",
  "--color-near-black": "#041f17",
  "--color-text-primary": "#eef7f1",
  "--color-text-secondary": "#b7d3c2",
  "--color-text-muted": "#8fb3a0",
  "--color-surface-card": "rgba(11, 61, 46, 0.78)",
  "--color-surface-elevated": "#0e4b39",
  "--color-surface-border": "rgba(53, 183, 121, 0.16)",
  "--color-surface-input": "rgba(6, 43, 32, 0.85)",
  "--pv-body-gradient":
    "radial-gradient(1100px 620px at 18% -8%, rgba(53, 183, 121, 0.16), transparent 60%), linear-gradient(165deg, #0b3d2e 0%, #062b20 52%, #041f17 100%)",
};

export const DEFAULT_THEME_COLOR = "forest";

/** localStorage key caching the picked theme for instant paint. */
export const THEME_STORAGE_KEY = "pv-theme-color";

export function isThemeColorId(value: unknown): value is string {
  return typeof value === "string" && THEME_COLORS.some((c) => c.id === value);
}

/** Resolve a stored value to its theme, gold for anything unknown. */
export function themeColor(value: unknown): ThemeColor {
  return (
    THEME_COLORS.find((c) => c.id === value) ??
    THEME_COLORS.find((c) => c.id === DEFAULT_THEME_COLOR)!
  );
}

/** CSS variables a theme overrides (the gold token family). */
export function themeCssVars(value: unknown): Record<string, string> {
  const c = themeColor(value);
  return {
    ...((c.id === "forest" || c.id === "green")
      ? FOREST_SURFACE_VARS
      : DEFAULT_SURFACE_VARS),
    "--color-gold": c.main,
    "--color-gold-2": c.light,
    "--color-gold-light": c.light,
    "--color-gold-ink": c.ink,
    "--color-text-ongold": c.ink,
    "--color-gold-bg": `color-mix(in srgb, ${c.main} 13%, transparent)`,
  };
}

/** Apply a theme to the live page and cache it for the next paint. */
export function applyThemeColor(value: unknown): ThemeColor {
  const c = themeColor(value);
  if (typeof document !== "undefined") {
    const root = document.documentElement.style;
    for (const [name, v] of Object.entries(themeCssVars(c.id))) {
      root.setProperty(name, v);
    }
    document.documentElement.dataset.theme = c.id;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, c.id);
  } catch {
    // ignore (private mode etc.)
  }
  return c;
}
