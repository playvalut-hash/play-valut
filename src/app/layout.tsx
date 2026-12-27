import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import ThemeSync from "./_theme-sync";
import { THEME_COLORS, THEME_STORAGE_KEY } from "@/lib/theme-colors";

// Fonts are SELF-HOSTED (Build 40): next/font/google fetched the CSS from
// Google at build time, and Vercel builds kept failing on that step
// ("next/font/google queries have exactly one entry", 10s build failure).
// Local files remove the build-time network dependency entirely — the same
// Google variable fonts, latin subset, one file per family.
const bricolage = localFont({
  src: [
    { path: "./fonts/bricolage-grotesque.woff2", weight: "500" },
    { path: "./fonts/bricolage-grotesque.woff2", weight: "700" },
    { path: "./fonts/bricolage-grotesque.woff2", weight: "800" },
  ],
  variable: "--font-bricolage",
  display: "swap",
});

const manrope = localFont({
  src: [
    { path: "./fonts/manrope.woff2", weight: "400" },
    { path: "./fonts/manrope.woff2", weight: "500" },
    { path: "./fonts/manrope.woff2", weight: "600" },
    { path: "./fonts/manrope.woff2", weight: "700" },
    { path: "./fonts/manrope.woff2", weight: "800" },
  ],
  variable: "--font-manrope",
  display: "swap",
});

const jetbrains = localFont({
  src: [
    { path: "./fonts/jetbrains-mono.woff2", weight: "500" },
    { path: "./fonts/jetbrains-mono.woff2", weight: "700" },
  ],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PlayVault",
  description: "PlayVault — your sweepstakes game lobby. Accounts, deposits and support in one place.",
  // PWA (2026-12-26): installable home-screen app + push notifications.
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "PlayVault",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport = {
  themeColor: "#0c1424",
  width: "device-width",
  initialScale: 1,
  // Mobile keyboard shrinks the layout viewport instead of overlaying
  // the page (2026-12-26: chat composer was clipped behind the
  // keyboard, only its top border visible).
  interactiveWidget: "resizes-content" as const,
};

/**
 * Applies the cached site theme colour before first paint (no gold
 * flash on repeat visits). ThemeSync then confirms against the
 * branding row and follows live changes. Palette inlined from
 * theme-colors so the two never drift.
 */
const THEME_PAINT_SCRIPT = `(function(){try{var id=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var map=${JSON.stringify(
  Object.fromEntries(
    THEME_COLORS.map((c) => [c.id, [c.main, c.light, c.ink]]),
  ),
)};var c=map[id];if(!c)return;var r=document.documentElement.style;r.setProperty("--color-gold",c[0]);r.setProperty("--color-gold-2",c[1]);r.setProperty("--color-gold-light",c[1]);r.setProperty("--color-gold-ink",c[2]);r.setProperty("--color-text-ongold",c[2]);r.setProperty("--color-gold-bg","color-mix(in srgb, "+c[0]+" 13%, transparent)");}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`h-full ${bricolage.variable} ${manrope.variable} ${jetbrains.variable}`}
    >
      <body className="min-h-full bg-navy text-text-primary antialiased">
        <script dangerouslySetInnerHTML={{ __html: THEME_PAINT_SCRIPT }} />
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
