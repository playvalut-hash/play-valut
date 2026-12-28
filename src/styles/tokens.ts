/**
 * PlayVault design tokens — single source of truth for colors, radius, shadows.
 *
 * UI/UX standard (PRD §7): no hardcoded colors in components — import from here.
 */
export const tokens = {
  colors: {
    /** Primary app background (home lobby). */
    navy: "#0b0e14",
    /** Deepest surfaces (chat, sheets, overlays). */
    nearBlack: "#04060a",
    /** Brand gold — primary actions, highlights, active states. */
    gold: "#D4AF37",
    /** Light gold — gradients, hover states. */
    goldLight: "#E8C96A",
    /** Success states (Approved, Active). */
    success: "#22c55e",
    /** Danger states (Reject, Delete). */
    danger: "#ef4444",
    /** Paid tag + informational accents. */
    teal: "#2bb3a3",

    text: {
      /** Headings, primary content. */
      primary: "#eef2f7",
      /** Secondary labels, timestamps, hints. */
      secondary: "#a7b2c3",
      /** Muted placeholders, disabled text. */
      muted: "#6d7a8f",
      /** Text on gold buttons/badges. */
      onGold: "#041f17",
    },

    surface: {
      /** Cards, sheets, message bubbles. */
      card: "#151a26",
      /** Elevated cards, popovers, modals. */
      elevated: "#1b2231",
      /** Borders, dividers. */
      border: "#232c3e",
      /** Input backgrounds. */
      input: "#151a26",
    },
  },

  radius: {
    sm: "0.375rem",
    md: "0.75rem",
    lg: "1rem",
    xl: "1.5rem",
    full: "9999px",
  },

  shadows: {
    /** Soft card lift on dark background. */
    card: "0 4px 16px rgba(0, 0, 0, 0.35)",
    /** Gold buttons / highlighted tiles. */
    gold: "0 4px 20px color-mix(in srgb, var(--color-gold) 25%, transparent)",
    /** Modals and sheets. */
    modal: "0 12px 48px rgba(0, 0, 0, 0.55)",
  },

  /** Player app phone frame (desktop). */
  phoneFrame: {
    maxWidth: "440px",
  },
} as const;

export type Tokens = typeof tokens;
