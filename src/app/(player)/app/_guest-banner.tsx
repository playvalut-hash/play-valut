"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import {
  isActivateOpen,
  setActivateOpen,
  subscribeActivate,
} from "./_guest-activate-store";
import { trackGuestDevice } from "./_actions";
import { prepareGuestGoogleActivation } from "./_guest-activate-actions";

/** Guest banner + activate sheet. Shows ONLY for anonymous (guest)
 *  sessions. The guest's chat, accounts and deposits already live
 *  under their anonymous user id — activation CONVERTS that same user
 *  (it never creates a second account), so nothing is lost: Google
 *  linkIdentity converts the anonymous user to a Google user with
 *  the same id; the callback lands back on /app.
 *  Activation is Google-only (owner direction, same as the removed
 *  email registration): no email/password form lives here anymore.
 *  The sheet's open state is shared through _guest-activate-store so
 *  the persistent sidebar / drawer "Activate account" entry opens
 *  this same sheet. Until anonymous sign-ins are enabled in Supabase
 *  this banner never appears, because no anonymous session can
 *  exist. */
export default function GuestBanner({
  guestModeEnabled,
}: {
  /** Site-wide guest switch (migration 0029): when false, new guest
   *  entry is hidden elsewhere, but THIS banner stays — existing
   *  guests are pushed to activate, never kicked out. */
  guestModeEnabled: boolean;
}) {
  // The chat owns the full screen: there the banner is a plain row above
  // it, elsewhere it sticks under the top bar.
  const chat = usePathname() === "/app/chat";
  const [isGuest, setIsGuest] = useState(false);
  const [open, setOpenState] = useState(isActivateOpen());
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let on = true;
    import("@/lib/supabase/client")
      .then(({ createClient }) => createClient().auth.getUser())
      .then(({ data }) => {
        if (on) setIsGuest(data.user?.is_anonymous === true);
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);

  // Device tracking (migration 0031): once per guest session, link
  // this browser to the guest so a return visit is recognised even
  // after the guest's own rows were swept. The id lives in this
  // browser's localStorage, so it survives logout — that is the point:
  // logout hides the thread, but the device memory stays.
  useEffect(() => {
    if (!isGuest) return;
    try {
      let deviceKey = window.localStorage.getItem("pv_device_id");
      if (!deviceKey) {
        deviceKey =
          typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `pv-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        window.localStorage.setItem("pv_device_id", deviceKey);
      }
      void trackGuestDevice(deviceKey)
        .then((res) => {
          try {
            // One console line per guest session: the tracking outcome
            // (ok / which guard fired / the RPC error) — read it in
            // DevTools Console when guest recognition misbehaves.
            console.info("[guest-tracking]", res);
            window.sessionStorage.setItem(
              "pv_track_debug",
              JSON.stringify(res),
            );
          } catch {
            // Logging must never break the guest flow.
          }
        })
        .catch(() => {});
    } catch {
      // No storage (private mode) — guest flow continues untracked.
    }
  }, [isGuest]);

  useEffect(
    () => subscribeActivate(() => setOpenState(isActivateOpen())),
    [],
  );

  // Admin-sent activation links land here: /app?activate=1 opens the
  // sheet on its own, then the param is dropped so a refresh doesn't
  // pop it again. (A registered player landing here sees nothing —
  // the banner only renders for guests.)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("activate") === "1") {
        setActivateOpen(true);
        params.delete("activate");
        const next = params.toString();
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${next ? `?${next}` : ""}`,
        );
      }
    } catch {
      // Odd URL — the sidebar entry still opens the sheet by hand.
    }
  }, []);

  if (!isGuest) return null;

  async function handleGoogle() {
    setNotice(null);
    setBusy(true);
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error } = await supabase.auth.linkIdentity({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (!error) return;
      // Manual linking is disabled in Supabase Auth (verified live:
      // linkIdentity returns manual_linking_disabled), and the same
      // fallback covers a Google identity that already belongs to
      // another account. Fall back to a plain Google sign-in; the
      // signed cookie minted server-side lets the callback merge
      // this guest's chat/games/deposits into the Google account,
      // so activation still loses nothing. Plain Google LOGIN was
      // never affected — it never needed manual linking.
      const code = (error as { code?: string }).code;
      if (code === "manual_linking_disabled" || code === "identity_already_exists") {
        const prepared = await prepareGuestGoogleActivation();
        if (prepared.ok) {
          const { error: oauthErr } = await supabase.auth.signInWithOAuth({
            provider: "google",
            options: {
              redirectTo: `${window.location.origin}/auth/callback`,
            },
          });
          if (!oauthErr) return;
        }
      }
      setNotice("Google sign-in could not start. Please try again.");
      // On success the browser leaves for Google; the callback brings
      // the same (now linked/merged) user back to /app.
    } catch {
      setNotice("Google sign-in could not start. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* Sticky and solid: it used to scroll away, so guests lost it.
          Sits under the top bar and the offers ticker (--pv-ticker-h
          is 0 with no ticker; the ticker is a side rail on desktop). */}
      <div className={`${
          chat
            ? "my-2"
            : "sticky top-[calc(3.5rem+env(safe-area-inset-top)+var(--pv-ticker-h))] z-20 mt-3 md:top-[calc(4.5rem+var(--pv-ticker-h))] lg:top-[4.5rem]"
        } mx-4 flex shrink-0 items-center gap-3 rounded-2xl border border-line-2 bg-surface-elevated px-4 py-2.5 shadow-lg shadow-black/25`}>
        <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-text-primary">
          {guestModeEnabled
            ? "You are playing as a guest. Activate to keep your chat."
            : "Guest mode is off. Activate now to keep your chat, games and deposits."}
        </p>
        <button
          type="button"
          onClick={() => setActivateOpen(true)}
          className="min-h-[40px] shrink-0 rounded-full bg-gold px-4 text-[13px] font-bold text-gold-ink transition hover:brightness-110"
        >
          Activate
        </button>
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-[75] flex items-end justify-center bg-black/60 p-4 sm:items-center"
          onClick={() => setActivateOpen(false)}
        >
          <div
            className="w-full max-w-[400px] rounded-2xl border border-line-2 bg-surface-elevated p-5 shadow-2xl shadow-black/50"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Keep your chat</h2>
              <button
                type="button"
                onClick={() => setActivateOpen(false)}
                className="px-2 py-1 text-xl leading-none text-ink-3"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <p className="mt-1 text-sm leading-relaxed text-ink-2">
              Your chat, games and deposits stay exactly where they are.
              Nothing is lost.
            </p>

            {notice ? (
              <div className="mt-4 rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-gold">
                {notice}
              </div>
            ) : null}

            <button
              type="button"
              onClick={handleGoogle}
              disabled={busy}
              className="mt-4 flex w-full items-center justify-center gap-3 rounded-2xl border py-3.5 text-[15px] font-semibold transition hover:border-gold/50 disabled:opacity-60"
              style={{ borderColor: "var(--color-line)", background: "var(--color-bg)", color: "var(--color-ink)" }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" role="img" aria-label="Google">
                <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.1A12 12 0 0 0 12 24z" />
                <path fill="#FBBC05" d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28v-3.1H1.29a12 12 0 0 0 0 10.76l3.98-3.1z" />
                <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.98 11.98 0 0 0 12 0 12 12 0 0 0 1.29 6.62l3.98 3.1C6.22 6.88 8.87 4.77 12 4.77z" />
              </svg>
              Continue with Google
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
