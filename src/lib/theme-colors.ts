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
 * (branding.theme_color, migration 0044); unknown falls back gold.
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
] as const;

export const DEFAULT_THEME_COLOR = "gold";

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
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, c.id);
  } catch {
    // ignore (private mode etc.)
  }
  return c;
}
