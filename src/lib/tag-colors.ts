import { normalizeTag } from "./utils";

/**
 * Colourful player tags (2026-12-28): every applied tag carries its
 * own colour, the SAME in the inbox row, the thread header and the
 * details panel. Known tags get fixed colours; a custom tag picks a
 * stable colour from the palette by hashing its normalized name, so
 * it looks identical everywhere and on every load. Inline styles
 * (not dynamic Tailwind classes) so nothing is purged.
 */
export interface TagColor {
  /** Chip text colour. */
  text: string;
  /** Chip background (translucent tint of the same hue). */
  bg: string;
  /** Chip border (translucent, stronger than bg). */
  border: string;
  /** Solid dot colour. */
  dot: string;
}

function tint(hex: string): TagColor {
  return {
    text: hex,
    bg: `${hex}24`, // ~14% alpha
    border: `${hex}80`, // 50% alpha
    dot: hex,
  };
}

const KNOWN: Record<string, string> = {
  vip: "#f5b942", // gold
  paid: "#34d399", // green
  "high roller": "#c084fc", // purple
  "follow-up": "#60a5fa", // blue
  "follow up": "#60a5fa",
  "bonus hunter": "#fb923c", // orange
  "at risk": "#f87171", // red
  "new player": "#2dd4bf", // teal (legacy stored tag)
  "new customer": "#2dd4bf", // teal
};

/** Palette for custom tags — bright on the navy admin surfaces. */
const PALETTE = [
  "#f472b6", // pink
  "#22d3ee", // cyan
  "#a3e635", // lime
  "#a78bfa", // violet
  "#fb7185", // rose
  "#38bdf8", // sky
  "#fbbf24", // amber
  "#4ade80", // green
  "#e879f9", // fuchsia
  "#94a3b8", // slate
];

export function tagColor(tag: string): TagColor {
  const key = normalizeTag(tag);
  const known = KNOWN[key];
  if (known) return tint(known);
  // Deterministic hash so a custom tag keeps its colour everywhere.
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return tint(PALETTE[hash % PALETTE.length]);
}

/** Display label for a stored tag (2027-01-02): admin UI says
 * "customer" everywhere, so the legacy stored "new player" tag
 * shows as "new customer" without rewriting stored data. */
export function displayTagLabel(tag: string): string {
  return normalizeTag(tag) === "new player" ? "new customer" : tag;
}
