"use client";

import { useEffect, useState } from "react";
import ToggleSwitch from "../toggle-switch";
import { useRouter } from "next/navigation";

import type { AdminInfo, BrandingRow } from "../../../_actions";
import {
  removeBrandLogo,
  updateBranding,
  updateContactLinks,
  updateChatBubbleColor,
  updateEmailSignup,
  updateGuestMode,
  updateHeroConfig,
  updateMarketingPage,
  updateThemeColor,
  uploadBrandLogo,
} from "../../../_actions";
import { BUBBLE_COLORS, bubbleColor } from "@/lib/bubble-colors";
import { THEME_COLORS, applyThemeColor } from "@/lib/theme-colors";
import type { ContactChannelId, ContactLinks } from "@/lib/contact-links";
import { HERO_SOUNDS, type HeroConfig } from "@/lib/hero";
import {
  setHeroMusicVolume,
  startHeroMusic,
  stopHeroMusic,
} from "@/lib/hero-music";
import {
  EyeIcon,
  FacebookIcon,
  ImageIcon,
  TelegramIcon,
  UploadIcon,
  WhatsAppIcon,
} from "@/components/icons";

const CONTACT_CHANNELS: Array<{
  id: ContactChannelId;
  label: string;
  placeholder: string;
  bg: string;
  Icon: typeof WhatsAppIcon;
}> = [
  {
    id: "whatsapp",
    label: "WhatsApp",
    placeholder: "Number with country code, e.g. +1 555 123 4567",
    bg: "#25D366",
    Icon: WhatsAppIcon,
  },
  {
    id: "facebook",
    label: "Facebook page",
    placeholder: "facebook.com/yourpage",
    bg: "#1877F2",
    Icon: FacebookIcon,
  },
  {
    id: "telegram",
    label: "Telegram",
    placeholder: "@yourhandle or t.me/yourhandle",
    bg: "#229ED9",
    Icon: TelegramIcon,
  },
];

/** Live preview: miniature mock of the player sign-in screen. */
function LivePreview({ branding }: { branding: BrandingRow }) {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-navy px-6 py-10">
      <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border border-gold/40 bg-gold/10">
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="Brand logo" className="h-full w-full object-cover" />
        ) : (
          <span className="text-xl font-bold text-gold">P</span>
        )}
      </span>
      <p className="mt-3 text-lg font-bold">
        <span className="text-text-primary">
          {branding.brandName.replace(/(Vault|Valut)$/i, "").trim() || branding.brandName}
        </span>{" "}
        <span className="text-gold">
          {/(Vault|Valut)$/i.test(branding.brandName) ? branding.brandName.match(/(Vault|Valut)$/i)?.[0] : ""}
        </span>
      </p>
      <p className="mt-4 text-sm font-semibold text-text-primary">{branding.signinHeading}</p>
      <p className="mt-1 max-w-[220px] text-center text-xs text-text-secondary">
        {branding.signinSubtext}
      </p>
      <div className="mt-5 w-full max-w-[220px] space-y-2">
        <div className="flex items-center gap-2 rounded-md border border-gold/40 bg-surface-input px-3 py-2">
          <span className="text-xs text-text-muted">Email</span>
        </div>
        <div className="flex items-center justify-between rounded-md border border-gold/40 bg-surface-input px-3 py-2">
          <span className="text-xs text-text-muted">Password</span>
          <EyeIcon className="h-3.5 w-3.5 text-text-muted" />
        </div>
        <div className="rounded-md bg-gold py-2 text-center text-xs font-semibold text-gold-ink">
          Sign In
        </div>
      </div>
      <p className="mt-4 text-[10px] uppercase tracking-wide text-text-muted">
        Live preview
      </p>
    </div>
  );
}

/** Branding page: brand name, logo upload, sign-in copy + live preview. */
export default function BrandingEditor({
  admin,
  branding,
}: {
  admin: AdminInfo;
  branding: BrandingRow;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    brandName: branding.brandName,
    signinHeading: branding.signinHeading,
    signinSubtext: branding.signinSubtext,
  });
  const [logoUrl, setLogoUrl] = useState<string | null>(branding.logoUrl);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [guestMode, setGuestMode] = useState(branding.guestModeEnabled);
  const [marketingPage, setMarketingPage] = useState(branding.marketingPageEnabled);
  const [emailSignup, setEmailSignup] = useState(branding.emailSignupEnabled);
  const [bubbleColorId, setBubbleColorId] = useState(branding.chatBubbleColor);
  const [themeColorId, setThemeColorId] = useState(branding.themeColor);
  const [contactLinks, setContactLinks] = useState<ContactLinks>(
    branding.contactLinks,
  );
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactSaved, setContactSaved] = useState(false);
  const [hero, setHero] = useState<HeroConfig>(branding.hero);
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroError, setHeroError] = useState<string | null>(null);
  const [heroSaved, setHeroSaved] = useState(false);
  const [previewTrack, setPreviewTrack] = useState<string | null>(null);
  // Stop the music preview when leaving Branding.
  useEffect(() => () => stopHeroMusic(), []);

  const preview: BrandingRow = {
    brandName: form.brandName || branding.brandName,
    logoPath: branding.logoPath,
    logoUrl,
    signinHeading: form.signinHeading || branding.signinHeading,
    signinSubtext: form.signinSubtext || branding.signinSubtext,
    guestModeEnabled: guestMode,
    marketingPageEnabled: marketingPage,
    emailSignupEnabled: emailSignup,
    chatBubbleColor: bubbleColorId,
    themeColor: themeColorId,
    spinPrizes: branding.spinPrizes,
    contactLinks,
    hero,
    recentSpins: branding.recentSpins,
  };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await updateBranding(admin.id, form);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save branding");
    } finally {
      setBusy(false);
    }
  }

  async function onSaveContactLinks() {
    setContactBusy(true);
    setContactError(null);
    setContactSaved(false);
    const res = await updateContactLinks(admin.id, contactLinks);
    setContactBusy(false);
    if (!res.ok) {
      setContactError(res.error);
      return;
    }
    setContactSaved(true);
    router.refresh();
  }

  async function onSaveHero() {
    setHeroBusy(true);
    setHeroError(null);
    setHeroSaved(false);
    const res = await updateHeroConfig(admin.id, hero);
    setHeroBusy(false);
    if (!res.ok) {
      setHeroError(res.error);
      return;
    }
    setHeroSaved(true);
    router.refresh();
  }

  function heroLines(key: "ticker" | "headlines" | "bottom", label: string, hint: string) {
    const lines = hero[key];
    const setLines = (next: string[]) => {
      setHero((prev) => ({ ...prev, [key]: next }));
      setHeroSaved(false);
    };
    return (
      <div className="mt-4">
        <span className={labelCls}>{label}</span>
        <p className="mb-2 text-[11px] leading-relaxed text-text-muted">{hint}</p>
        <div className="space-y-2">
          {lines.map((line, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                value={line}
                onChange={(e) =>
                  setLines(lines.map((l, j) => (j === i ? e.target.value : l)))
                }
                aria-label={`${label} line ${i + 1}`}
                className={inputCls}
              />
              <button
                type="button"
                onClick={() => setLines(lines.filter((_, j) => j !== i))}
                disabled={lines.length <= 1}
                aria-label={`Remove ${label} line ${i + 1}`}
                className="admin-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-surface-border text-text-muted hover:text-danger disabled:opacity-30"
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setLines([...lines, ""])}
          className="admin-focus mt-2 rounded-md border border-surface-border px-3 py-1.5 text-[12px] font-semibold text-text-secondary hover:text-gold"
        >
          + Add more
        </button>
      </div>
    );
  }

  async function onLogoFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const { url } = await uploadBrandLogo(admin.id, fd);
      setLogoUrl(url);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload logo");
    } finally {
      setUploading(false);
    }
  }

  async function onRemoveLogo() {
    setRemoving(true);
    setError(null);
    try {
      const res = await removeBrandLogo(admin.id);
      if (!res.ok) {
        setError(res.error);
      } else {
        setLogoUrl(null);
        router.refresh();
      }
    } catch {
      setError("Could not remove logo");
    } finally {
      setRemoving(false);
    }
  }

  async function onToggleGuestMode(next: boolean) {
    setGuestMode(next);
    setError(null);
    try {
      const res = await updateGuestMode(admin.id, next);
      if (!res.ok) {
        setError(res.error);
        setGuestMode(!next);
      }
    } catch {
      setError("Could not save guest mode");
      setGuestMode(!next);
    }
  }

  async function onToggleMarketingPage(next: boolean) {
    setMarketingPage(next);
    setError(null);
    try {
      const res = await updateMarketingPage(admin.id, next);
      if (!res.ok) {
        setError(res.error);
        setMarketingPage(!next);
      }
    } catch {
      setError("Could not save marketing page setting");
      setMarketingPage(!next);
    }
  }

  async function onToggleEmailSignup(next: boolean) {
    setEmailSignup(next);
    setError(null);
    try {
      const res = await updateEmailSignup(admin.id, next);
      if (!res.ok) {
        setError(res.error);
        setEmailSignup(!next);
      }
    } catch {
      setError("Could not save email sign-up setting");
      setEmailSignup(!next);
    }
  }

  async function onPickBubbleColor(next: string) {
    const previous = bubbleColorId;
    setBubbleColorId(next);
    setError(null);
    try {
      const res = await updateChatBubbleColor(admin.id, next);
      if (!res.ok) {
        setError(res.error);
        setBubbleColorId(previous);
      }
    } catch {
      setError("Could not save bubble colour");
      setBubbleColorId(previous);
    }
  }


  async function onPickThemeColor(next: string) {
    const previous = themeColorId;
    // Instant preview: the whole admin page (and the live preview
    // card) recolours now; open player/admin tabs follow via
    // realtime. Theme and chat bubble colours are independent:
    // changing the theme never touches the bubble colour.
    setThemeColorId(next);
    applyThemeColor(next);
    setError(null);
    try {
      const res = await updateThemeColor(admin.id, next);
      if (!res.ok) {
        setError(res.error);
        setThemeColorId(previous);
        applyThemeColor(previous);
        return;
      }
    } catch {
      setError("Could not save theme colour");
      setThemeColorId(previous);
      applyThemeColor(previous);
    }
  }

  const inputCls =
    "admin-focus w-full rounded-md border border-surface-border bg-surface-input px-2.5 py-2 text-[13px] text-text-primary placeholder:text-text-muted";
  const labelCls = "mb-1 block text-[11px] font-medium text-text-secondary";

  return (
    <div className="admin-thin-scroll h-full overflow-y-auto p-4">
      <h1 className="text-base font-semibold text-text-primary">Branding</h1>
      <p className="mt-0.5 text-xs text-text-muted">
        Applies to the customer sign-in screen and app header
      </p>
      <p className="mt-2 text-xs">
        <a
          href="/"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-gold hover:underline"
        >
          View live site ↗
        </a>
        <span className="text-text-muted">
          {" "}— the public Home / Games / About / Contact page guests see.
        </span>
      </p>

      {error && (
        <div role="alert" className="mt-3 max-w-2xl rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-surface-border bg-surface-card p-4">
          <label className="mb-3 block">
            <span className={labelCls}>Brand name</span>
            <input
              value={form.brandName}
              onChange={(e) => setForm((f) => ({ ...f, brandName: e.target.value }))}
              placeholder="PlayVault"
              className={inputCls}
            />
          </label>
          <label className="mb-3 block">
            <span className={labelCls}>Sign-in heading</span>
            <input
              value={form.signinHeading}
              onChange={(e) => setForm((f) => ({ ...f, signinHeading: e.target.value }))}
              className={inputCls}
            />
          </label>
          <label className="mb-4 block">
            <span className={labelCls}>Sign-in sub-text</span>
            <input
              value={form.signinSubtext}
              onChange={(e) => setForm((f) => ({ ...f, signinSubtext: e.target.value }))}
              className={inputCls}
            />
          </label>

          <span className={labelCls}>Logo</span>
          <div className="flex items-center gap-3">
            <span className="relative inline-flex shrink-0">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt="Brand logo" className="h-12 w-12 rounded-full border border-surface-border object-cover" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-surface-border text-text-muted">
                  <ImageIcon className="h-5 w-5" />
                </span>
              )}
              {logoUrl && (
                <button
                  type="button"
                  onClick={() => void onRemoveLogo()}
                  disabled={removing}
                  aria-label="Remove logo"
                  title="Remove logo"
                  className="admin-focus absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-danger text-xs font-bold leading-none text-white shadow hover:brightness-110 disabled:opacity-50"
                >
                  ×
                </button>
              )}
            </span>
            <label className="admin-focus inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-surface-border px-3 py-2 text-[13px] text-text-secondary hover:text-gold">
              <UploadIcon className="h-4 w-4" />
              {uploading ? "Uploading…" : "Upload logo"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  void onLogoFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="admin-focus mt-5 rounded-md bg-gold px-4 py-2 text-[13px] font-semibold text-gold-ink hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save branding"}
          </button>

          <div className="mt-6 border-t border-surface-border pt-4">
            <span className={labelCls}>Site theme colour</span>
            <div className="flex flex-wrap gap-2">
              {THEME_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void onPickThemeColor(c.id)}
                  aria-pressed={themeColorId === c.id}
                  title={c.label}
                  className={`admin-focus flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold transition ${
                    themeColorId === c.id
                      ? "border-gold text-text-primary"
                      : "border-surface-border text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <span
                    className="h-4 w-4 shrink-0 rounded-full border border-black/30"
                    style={{ background: c.swatch ?? c.main }}
                  />
                  {c.label}
                  {themeColorId === c.id ? <span aria-hidden>✓</span> : null}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
              Every gold accent changes to this colour on both sides —
              buttons, highlights, links, badges and active states,
              customer site and admin site. Forest also turns the
              sidebar and backgrounds premium dark green. Applies
              instantly, saves instantly. Needs migration 0044.
            </p>
          </div>

          <div className="mt-6 border-t border-surface-border pt-4">
            <span className={labelCls}>Chat bubble colour</span>
            <div className="flex flex-wrap gap-2">
              {BUBBLE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void onPickBubbleColor(c.id)}
                  aria-pressed={bubbleColorId === c.id}
                  title={c.label}
                  className={`admin-focus flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold transition ${
                    bubbleColorId === c.id
                      ? "border-gold text-text-primary"
                      : "border-surface-border text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <span
                    className="h-4 w-4 shrink-0 rounded-full border border-black/30"
                    style={{ backgroundColor: c.bg }}
                  />
                  {c.label}
                  {bubbleColorId === c.id ? <span aria-hidden>✓</span> : null}
                </button>
              ))}
            </div>
            <div className="mt-3 max-w-[320px] space-y-1.5 rounded-lg bg-near-black p-3">
              <div className="flex justify-end">
                <p
                  className="max-w-[85%] rounded-2xl rounded-br-[5px] px-3 py-2 text-[13px] font-semibold"
                  style={{
                    backgroundColor: bubbleColor(bubbleColorId).bg,
                    color: bubbleColor(bubbleColorId).text,
                  }}
                >
                  Hi, I want a game account please
                </p>
              </div>
              <div className="flex justify-start">
                <p className="max-w-[85%] rounded-2xl rounded-bl-[5px] border border-surface-border bg-surface-card px-3 py-2 text-[13px] text-text-primary">
                  Sure, one moment
                </p>
              </div>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
              Own messages use this colour on both sites, customer side and
              agent side. The other side stays dark. Saves instantly. Needs migration 0042.
            </p>
          </div>

          <div className="mt-6 border-t border-surface-border pt-4">
            <span className={labelCls}>Spin &amp; Win</span>
            <p className="text-[11px] leading-relaxed text-text-muted">
              3 free spins per registered customer per day. Spin 1 adds
              random 2 to 5 points, spin 2 removes the same points
              (coins back to 0), spin 3 is try again. Points exist
              only inside the wheel. Needs migrations 0045 and 0047.
            </p>
            {branding.recentSpins.length > 0 ? (
              <div className="mt-4">
                <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Recent spins
                </span>
                <ul className="divide-y divide-surface-border rounded-md border border-surface-border">
                  {branding.recentSpins.map((spin, i) => (
                    <li
                      key={`${spin.createdAt}-${i}`}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-[12px]"
                    >
                      <span className="min-w-0 truncate font-semibold text-text-primary">
                        {spin.playerName}
                      </span>
                      <span className="shrink-0 text-gold">{spin.prizeLabel}</span>
                      <span className="shrink-0 text-text-muted">
                        {new Date(spin.createdAt).toLocaleDateString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="mt-6 border-t border-surface-border pt-4">
            <span className={labelCls}>Home hero</span>
            <p className="text-[11px] leading-relaxed text-text-muted">
              The moving promo ticker, rotating headline, moving games
              row and bottom ticker on the customer home. Text shows
              exactly as typed. Add as many lines as you like. Needs
              migration 0048.
            </p>
            {heroLines("ticker", "Promo ticker (top, moving)", "Moves across the top of the customer home, one line after another.")}
            {heroLines("headlines", "Headline variations", "The big hero wording rotates through these. The last word shows in the accent colour. 5 built in — edit or add more.")}
            {heroLines("bottom", "Bottom ticker (offers / winners)", "Moves under the games row. Put offers or winner lines here.")}
            <div className="mt-4">
              <span className={labelCls}>Background music</span>
              <div className="flex flex-wrap gap-2">
                {HERO_SOUNDS.map((sound) => (
                  <button
                    key={sound.id}
                    type="button"
                    aria-pressed={hero.sound === sound.id}
                    onClick={() => {
                      setHero((prev) => ({ ...prev, sound: sound.id }));
                      setHeroSaved(false);
                      // Tap = preview the looping track; tap the
                      // playing track again to stop it.
                      if (previewTrack === sound.id) {
                        stopHeroMusic();
                        setPreviewTrack(null);
                      } else {
                        startHeroMusic(sound.id, hero.volume);
                        setPreviewTrack(sound.id);
                      }
                    }}
                    className={`admin-focus rounded-full border px-3 py-1.5 text-[12px] font-semibold transition ${
                      hero.sound === sound.id
                        ? "border-gold text-text-primary"
                        : "border-surface-border text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {previewTrack === sound.id ? "⏸ " : "▶ "}
                    {sound.label}
                    {hero.sound === sound.id ? <span aria-hidden> ✓</span> : null}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-text-muted">
                Casino-lobby background music, looping. Tap a track
                to preview it, tap again to stop. Customers hear it
                when they unmute with the speaker button on the
                ticker (browsers need that first tap), and can
                adjust their own volume with the slider there.
              </p>
              <div className="mt-3 flex items-center gap-3">
                <span className="shrink-0 text-[13px] font-semibold text-text-primary">
                  Music volume
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={hero.volume}
                  aria-label="Music volume"
                  onChange={(e) => {
                    const volume = Number(e.target.value);
                    setHero((prev) => ({ ...prev, volume }));
                    setHeroSaved(false);
                    // Preview follows the slider live.
                    setHeroMusicVolume(volume);
                  }}
                  className="min-w-0 flex-1 accent-emerald-400"
                />
                <span className="w-10 shrink-0 text-right text-[13px] font-bold text-text-primary">
                  {hero.volume}%
                </span>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <ToggleSwitch
                  label="Start muted"
                  checked={hero.mutedDefault}
                  onChange={(next) => {
                    setHero((prev) => ({ ...prev, mutedDefault: next }));
                    setHeroSaved(false);
                  }}
                />
                <span className="text-[13px] text-text-primary">
                  {hero.mutedDefault ? "On — music starts muted" : "Off — music on after first tap"}
                </span>
              </div>
            </div>
            {heroError ? (
              <p role="alert" className="mt-3 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[12px] font-semibold text-danger">
                {heroError}
              </p>
            ) : null}
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => void onSaveHero()}
                disabled={heroBusy}
                className="admin-focus rounded-md bg-gold px-4 py-2 text-[13px] font-semibold text-gold-ink hover:opacity-90 disabled:opacity-50"
              >
                {heroBusy ? "Saving…" : "Save hero"}
              </button>
              {heroSaved ? (
                <span className="text-[12px] font-semibold text-gold">Saved</span>
              ) : null}
            </div>
          </div>

          <div className="mt-6 border-t border-surface-border pt-4">
            <span className={labelCls}>Contact buttons</span>
            <p className="mb-3 text-[11px] leading-relaxed text-text-muted">
              Small floating icons on the customer site. Fill a link or
              number and switch it on — empty or off means no button.
              Needs migration 0046.
            </p>
            <div className="space-y-3">
              {CONTACT_CHANNELS.map(({ id, label, placeholder, bg, Icon }) => (
                <div key={id} className="flex items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: bg }}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <input
                    value={contactLinks[id].value}
                    onChange={(e) => {
                      setContactLinks((prev) => ({
                        ...prev,
                        [id]: { ...prev[id], value: e.target.value },
                      }));
                      setContactSaved(false);
                    }}
                    placeholder={placeholder}
                    aria-label={`${label} link or number`}
                    className={inputCls}
                  />
                  <ToggleSwitch
                    label={`${label} button`}
                    checked={contactLinks[id].enabled}
                    onChange={(next) => {
                      setContactLinks((prev) => ({
                        ...prev,
                        [id]: { ...prev[id], enabled: next },
                      }));
                      setContactSaved(false);
                    }}
                  />
                </div>
              ))}
            </div>
            {contactError ? (
              <p role="alert" className="mt-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[12px] font-semibold text-danger">
                {contactError}
              </p>
            ) : null}
            <div className="mt-3 flex items-center gap-3">
              <button
                type="button"
                onClick={() => void onSaveContactLinks()}
                disabled={contactBusy}
                className="admin-focus rounded-md bg-gold px-4 py-2 text-[13px] font-semibold text-gold-ink hover:opacity-90 disabled:opacity-50"
              >
                {contactBusy ? "Saving…" : "Save contact buttons"}
              </button>
              {contactSaved ? (
                <span className="text-[12px] font-semibold text-gold">Saved</span>
              ) : null}
            </div>
          </div>

          {admin.role === "super_admin" ? (
            <div className="mt-6 border-t border-surface-border pt-4">
              <span className={labelCls}>Guest mode</span>
              <div className="flex items-center gap-3">
                <ToggleSwitch
                  label="Guest mode"
                  checked={guestMode}
                  onChange={(next) => void onToggleGuestMode(next)}
                />
                <span className="text-[13px] text-text-primary">
                  {guestMode ? "On — visitors can continue as guests" : "Off — no new guest entry"}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                Super admin only. Off hides guest entry on the marketing
                and login pages. Guests already inside keep working and
                are pushed to activate — they are never kicked out, so
                their chat is never lost. Needs migration 0029.
              </p>
              <span className="mb-1 mt-4 block text-[11px] font-medium text-text-secondary">Marketing page</span>
              <div className="flex items-center gap-3">
                <ToggleSwitch
                  label="Marketing page"
                  checked={marketingPage}
                  onChange={(next) => void onToggleMarketingPage(next)}
                />
                <span className="text-[13px] text-text-primary">
                  {marketingPage ? "On — guests see the marketing page" : "Off — guests go straight to login"}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                Super admin only. Off sends every guest at / straight to
                /login — no public marketing face. Signed-in customers
                still land in the app, and guest entry on the login page
                follows the guest mode switch above. Needs migration
                0030.
              </p>
              <span className="mb-1 mt-4 block text-[11px] font-medium text-text-secondary">Email sign-up</span>
              <div className="flex items-center gap-3">
                <ToggleSwitch
                  label="Email sign-up"
                  checked={emailSignup}
                  onChange={(next) => void onToggleEmailSignup(next)}
                />
                <span className="text-[13px] text-text-primary">
                  {emailSignup ? "On — customers can create an account with email" : "Off — Google and guest only for new customers"}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                Super admin only. Off hides the email sign-up form;
                the Sign up option opens a Google-only sign-up
                window. Guest entry and existing email sign-in keep
                working. Needs migration 0041.
              </p>
            </div>
          ) : null}
        </div>

        <div className="overflow-hidden rounded-lg border border-surface-border">
          <LivePreview branding={preview} />
        </div>
      </div>
    </div>
  );
}
