"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EyeIcon, EyeOffIcon } from "@/components/icons";
import LoginBackground from "@/components/login-background";
import {
  friendlyAuthError,
  fullName,
  validateSignup,
  type AuthMode,
  type SignupErrors,
} from "@/lib/auth-form";

const inputWrap =
  "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 transition focus-within:border-gold/60";
const inputStyle = { background: "var(--color-surface-input)", borderColor: "var(--color-line)" } as const;
const labelCls = "sr-only";
const labelStyle = { color: "var(--color-ink-2)" } as const;

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs text-danger">
      {message}
    </p>
  );
}

export default function LoginForm({
  oauthError,
  guestModeEnabled,
  emailSignupEnabled,
  initialMode = "signin",
}: {
  oauthError: boolean;
  /** Site-wide guest switch (migration 0029): false hides the guest
   *  button entirely — new guests can't enter, existing ones keep
   *  working and are pushed to activate instead. */
  guestModeEnabled: boolean;
  /** Email sign-up switch (migration 0041): false hides the email
   *  sign-up form — the bottom "Sign up" option still opens the
   *  sign-up window, with Google as the only create path. Guest and
   *  existing email sign-in remain. */
  emailSignupEnabled: boolean;
  initialMode?: AuthMode;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<SignupErrors>({});
  const [busy, setBusy] = useState<null | "email" | "google" | "guest" | "resend">(null);
  // Confirmation-link flow: the default Supabase email carries a
  // confirmation link, so that is the only verification step shown.
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const loading = busy !== null;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    oauthError ? "Google sign-in isn't set up yet. Use email instead." : null,
  );

  function switchMode(next: AuthMode) {
    if (busy || next === mode) return;
    setMode(next);
    setError(null);
    setNotice(null);
    setConfirmEmail(null);
    setFieldErrors({});
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy("email");
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(friendlyAuthError(signInError.message, "signin"));
        if (signInError.message.toLowerCase().includes("email not confirmed")) {
          setConfirmEmail(email.trim());
        }
        return;
      }
      router.push("/app");
      router.refresh();
    } catch {
      setError("Could not sign you in. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (!emailSignupEnabled) return;
    setError(null);
    setNotice(null);
    const errors = validateSignup({
      firstName,
      lastName,
      email,
      password,
      confirmPassword,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const name = fullName(firstName, lastName);
    setBusy("email");
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          // The DB trigger copies display_name into the players row,
          // so the player's real name is saved from the first moment.
          data: {
            display_name: name,
            full_name: name,
            first_name: firstName.trim(),
            last_name: lastName.trim(),
          },
        },
      });
      if (signUpError) {
        setError(friendlyAuthError(signUpError.message, "signup"));
        return;
      }
      // Supabase returns a user with no identities when the email is
      // already registered (it hides this to prevent enumeration).
      if (data.user && (data.user.identities?.length ?? 0) === 0) {
        setError(
          "An account with this email already exists. Sign in instead.",
        );
        return;
      }
      if (data.session) {
        router.push("/app");
        router.refresh();
        return;
      }
      // Confirmation is on: the email carries a confirmation link.
      setMode("signin");
      setConfirmEmail(email.trim());
      setNotice(
        `Account created! Check your email (${email.trim()}) and tap the confirmation link, then sign in.`,
      );
    } catch {
      setError("Could not create your account. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  /** Resend the confirmation LINK email (signup type). */
  async function handleResendConfirm() {
    if (busy || !confirmEmail) return;
    setError(null);
    setBusy("resend");
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: confirmEmail,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (resendError) {
        setError(friendlyAuthError(resendError.message, "signin"));
        return;
      }
      setNotice(
        `Confirmation email sent again to ${confirmEmail}. Tap the link in it, then sign in.`,
      );
    } catch {
      setError("Could not resend the confirmation email. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handleGoogle() {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy("google");
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (oauthErr) {
        setNotice("Google sign-in isn't set up yet. Use email instead.");
        setBusy(null);
      }
    } catch {
      setNotice("Google sign-in isn't set up yet. Use email instead.");
      setBusy(null);
    }
  }

  /** Guest entry: an anonymous Supabase session (no email, no password).
   *  The session IS a real session, so the proxy lets it straight into
   *  /app — games and chat work exactly like a signed-in player. The
   *  guest later converts the SAME user (linkIdentity / updateUser),
   *  so the chat carries over instead of being lost. */
  async function handleGuest() {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy("guest");
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: guestErr } = await supabase.auth.signInAnonymously();
      if (guestErr) {
        setNotice("Guest sign-in isn't enabled yet. Sign in with Google or email.");
        setBusy(null);
        return;
      }
      router.push("/app");
      router.refresh();
    } catch {
      setNotice("Guest sign-in isn't enabled yet. Sign in with Google or email.");
      setBusy(null);
    }
  }

  const isSignup = mode === "signup";
  // Email sign-up off: the sign-up window is Google-only, no form.
  const showEmailForm = !isSignup || emailSignupEnabled;

  return (
    <div
      className="relative flex min-h-dvh items-center justify-center overflow-hidden px-3 py-4"
      style={{ background: "var(--color-near-black)" }}
    >
      <LoginBackground />
      <main className="relative z-10 w-full max-w-[360px] rounded-[20px] border px-5 py-5 shadow-[0_18px_60px_rgba(0,0,0,0.6)] backdrop-blur-md"
        style={{ background: "color-mix(in srgb, var(--color-bg) 86%, transparent)", borderColor: "color-mix(in srgb, var(--color-gold) 28%, transparent)" }}>
        <div className="flex items-center justify-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-[10px] text-gold"
            style={{ background: "linear-gradient(145deg,#123524,#0a2317)", border: "1px solid color-mix(in srgb, var(--color-gold) 45%, transparent)" }} aria-hidden>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M12 2 21 12 12 22 3 12 12 2Z" stroke="currentColor" strokeWidth="1.6" />
              <path d="M12 7.5 16.5 12 12 16.5 7.5 12 12 7.5Z" fill="currentColor" />
            </svg>
          </span>
          <span className="text-[19px] font-extrabold tracking-wide" style={{ fontFamily: "var(--font-display)", color: "var(--color-ink)" }}>
            Play<span className="text-gold">Vault</span>
          </span>
        </div>
        <h1 className="mt-3 text-center text-[16px] font-bold" style={{ color: "var(--color-ink)" }}>
          {isSignup ? "Create account" : "Sign in"}
        </h1>

        {notice && <div role="status" className="mt-3 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold">{notice}</div>}
        {error && <div role="alert" className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</div>}
        {confirmEmail && (
          <button type="button" onClick={() => void handleResendConfirm()} disabled={loading}
            className="mt-2 w-full rounded-xl border py-2 text-xs font-semibold transition hover:border-gold/50 disabled:cursor-not-allowed disabled:opacity-60"
            style={{ borderColor: "var(--color-line)", color: "var(--color-ink)" }}>
            {busy === "resend" ? "Sending confirmation email…" : "Resend confirmation email"}
          </button>
        )}


        <>
        <button type="button" onClick={handleGoogle} disabled={loading}
          className="mt-4 flex w-full items-center justify-center gap-2.5 min-h-[46px] rounded-xl bg-white px-3 py-2.5 text-sm font-bold text-[#1f2937] shadow transition hover:bg-[#f3f4f6] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60">
          <svg width="17" height="17" viewBox="0 0 24 24" role="img" aria-label="Google">
            <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.1A12 12 0 0 0 12 24z" />
            <path fill="#FBBC05" d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28v-3.1H1.29a12 12 0 0 0 0 10.76l3.98-3.1z" />
            <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.98 11.98 0 0 0 12 0 12 12 0 0 0 1.29 6.62l3.98 3.1C6.22 6.88 8.87 4.77 12 4.77z" />
          </svg>
          {busy === "google"
            ? "Connecting to Google…"
            : isSignup
              ? "Sign up with Google"
              : "Continue with Google"}
        </button>

        {showEmailForm && (
        <>
        <div className="my-3 flex items-center gap-3" aria-hidden>
          <span className="h-px flex-1" style={{ background: "var(--color-line)" }} />
          <span className="text-[11px] font-medium" style={{ color: "var(--color-ink-3)" }}>or</span>
          <span className="h-px flex-1" style={{ background: "var(--color-line)" }} />
        </div>

        <form onSubmit={isSignup ? handleSignUp : handleSignIn} className="space-y-2.5" noValidate>
          {isSignup && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="signup-first-name" className={labelCls} style={labelStyle}>First name</label>
                <div className={inputWrap} style={inputStyle}>
                  <input id="signup-first-name" type="text" value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name" autoComplete="given-name"
                    aria-invalid={!!fieldErrors.firstName}
                    aria-describedby={fieldErrors.firstName ? "err-first-name" : undefined}
                    className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-ink-3 sm:text-sm" style={{ color: "var(--color-ink)" }} />
                </div>
                <FieldError id="err-first-name" message={fieldErrors.firstName} />
              </div>
              <div>
                <label htmlFor="signup-last-name" className={labelCls} style={labelStyle}>Last name</label>
                <div className={inputWrap} style={inputStyle}>
                  <input id="signup-last-name" type="text" value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name" autoComplete="family-name"
                    aria-invalid={!!fieldErrors.lastName}
                    aria-describedby={fieldErrors.lastName ? "err-last-name" : undefined}
                    className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-ink-3 sm:text-sm" style={{ color: "var(--color-ink)" }} />
                </div>
                <FieldError id="err-last-name" message={fieldErrors.lastName} />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="login-email" className={labelCls} style={labelStyle}>Email address</label>
            <div className={inputWrap} style={inputStyle}>
              <span className="shrink-0" style={{ color: "var(--color-ink-3)" }} aria-hidden>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
              </span>
              <input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" autoComplete="email" inputMode="email"
                aria-invalid={!!fieldErrors.email}
                aria-describedby={fieldErrors.email ? "err-email" : undefined}
                className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-ink-3 sm:text-sm" style={{ color: "var(--color-ink)" }} />
            </div>
            <FieldError id="err-email" message={fieldErrors.email} />
          </div>

          <div>
            <label htmlFor="login-password" className={labelCls} style={labelStyle}>Password</label>
            <div className={inputWrap} style={inputStyle}>
              <span className="shrink-0" style={{ color: "var(--color-ink-3)" }} aria-hidden>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
              </span>
              <input id="login-password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                autoComplete={isSignup ? "new-password" : "current-password"}
                aria-invalid={!!fieldErrors.password}
                aria-describedby={fieldErrors.password ? "err-password" : undefined}
                className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-ink-3 sm:text-sm" style={{ color: "var(--color-ink)" }} />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} className="shrink-0 p-1" style={{ color: "var(--color-ink-3)" }}>
                {showPassword ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
              </button>
            </div>
            <FieldError id="err-password" message={fieldErrors.password} />
          </div>

          {isSignup && (
            <div>
              <label htmlFor="signup-confirm-password" className={labelCls} style={labelStyle}>Confirm password</label>
              <div className={inputWrap} style={inputStyle}>
                <span className="shrink-0" style={{ color: "var(--color-ink-3)" }} aria-hidden>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                </span>
                <input id="signup-confirm-password" type={showConfirm ? "text" : "password"} value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password" autoComplete="new-password"
                  aria-invalid={!!fieldErrors.confirmPassword}
                  aria-describedby={fieldErrors.confirmPassword ? "err-confirm" : undefined}
                  className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-ink-3 sm:text-sm" style={{ color: "var(--color-ink)" }} />
                <button type="button" onClick={() => setShowConfirm((v) => !v)} aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"} className="shrink-0 p-1" style={{ color: "var(--color-ink-3)" }}>
                  {showConfirm ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                </button>
              </div>
              <FieldError id="err-confirm" message={fieldErrors.confirmPassword} />
            </div>
          )}

          <button type="submit" disabled={loading}
            className="flex w-full items-center justify-center gap-2 min-h-[46px] rounded-xl py-2.5 text-sm font-bold transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            style={{ background: "var(--color-gold)", color: "var(--color-gold-ink)" }}>
            {busy === "email"
              ? isSignup ? "Creating account…" : "Signing in…"
              : <>{isSignup ? "Create account" : "Sign in"}<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 12h15M13 5l7 7-7 7" /></svg></>}
          </button>
        </form>
        </>
        )}

        {!isSignup && (
          <div className="mt-3 text-center text-[13px]">
            <Link href="/forgot" className="font-medium text-text-muted hover:text-gold">Forgot password?</Link>
          </div>
        )}

        {guestModeEnabled ? (
          <button type="button" onClick={handleGuest} disabled={loading}
            className="mt-2.5 w-full text-center min-h-[40px] text-[13px] font-semibold transition hover:text-gold disabled:cursor-not-allowed disabled:opacity-60"
            style={{ color: "var(--color-ink-2)" }}>
            {busy === "guest" ? "Entering as guest…" : "Continue as guest"}
          </button>
        ) : null}

        <p className="mt-2 text-center text-[13px]" style={{ color: "var(--color-ink-2)" }}>
          {isSignup ? (
            <>
              Already have an account?{" "}
              <button type="button" onClick={() => switchMode("signin")} disabled={loading} className="font-bold text-gold hover:underline disabled:opacity-60">Sign in</button>
            </>
          ) : (
            <>
              Don&apos;t have an account?{" "}
              <button type="button" onClick={() => switchMode("signup")} disabled={loading} className="font-bold text-gold hover:underline disabled:opacity-60">Sign up</button>
            </>
          )}
        </p>

        <p className="mt-3 text-center text-[11px]" style={{ color: "var(--color-ink-3)" }}>
          <Link href="/terms" className="underline hover:text-gold">Terms</Link> · <Link href="/privacy" className="underline hover:text-gold">Privacy</Link>
        </p>
        </>
      </main>
    </div>
  );
}
