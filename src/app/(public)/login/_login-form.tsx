"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { EyeIcon, EyeOffIcon } from "@/components/icons";
import {
  friendlyAuthError,
  friendlyOtpError,
  fullName,
  normalizeOtpCode,
  validateOtpCode,
  validateSignup,
  type AuthMode,
  type SignupErrors,
} from "@/lib/auth-form";

const inputWrap =
  "flex items-center gap-3 rounded-2xl border px-4 py-3.5 transition focus-within:border-gold/60";
const inputStyle = { background: "#0c1424", borderColor: "#232c3e" } as const;
const labelCls = "mb-1.5 block text-[13px] font-semibold";
const labelStyle = { color: "#cbd5e1" } as const;

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 text-[13px] text-[#ff6b5e]">
      {message}
    </p>
  );
}

export default function LoginForm({
  branding,
  oauthError,
  guestModeEnabled,
  initialMode = "signin",
}: {
  branding: { brand_name: string; signin_heading: string; signin_subtext: string };
  oauthError: boolean;
  /** Site-wide guest switch (migration 0029): false hides the guest
   *  button entirely — new guests can't enter, existing ones keep
   *  working and are pushed to activate instead. */
  guestModeEnabled: boolean;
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
  const [busy, setBusy] = useState<null | "email" | "google" | "guest" | "verify" | "resend">(null);
  // Email-code step: after Create account (confirmation on) the same
  // page asks for the 6-digit code instead of a confirmation link.
  const [otpEmail, setOtpEmail] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);
  const loading = busy !== null;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    oauthError ? "Google sign-in isn't set up yet — use email instead." : null,
  );

  function switchMode(next: AuthMode) {
    if (busy || next === mode) return;
    setMode(next);
    setError(null);
    setNotice(null);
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
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(friendlyAuthError(signInError.message, "signin"));
        if (signInError.message.toLowerCase().includes("email not confirmed")) {
          setOtpEmail(email.trim());
          setOtpCode("");
          setOtpError(null);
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
      // Confirmation is on: stay on this page and ask for the
      // 6-digit code from the email (template must show {{ .Token }}).
      setOtpEmail(email.trim());
      setOtpCode("");
      setOtpError(null);
      setNotice(`We sent a 6-digit code to ${email.trim()}. Enter it below to verify your account.`);
    } catch {
      setError("Could not create your account. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handleVerifyOtp(codeOverride?: string) {
    if (busy || !otpEmail) return;
    const code = normalizeOtpCode(codeOverride ?? otpCode);
    const problem = validateOtpCode(code);
    setOtpError(problem);
    if (problem) return;
    setError(null);
    setBusy("verify");
    try {
      const supabase = createClient();
      // Signup confirmations verify as type "signup"; some projects
      // issue the same code as type "email" — accept either.
      let result = await supabase.auth.verifyOtp({ email: otpEmail, token: code, type: "signup" });
      if (result.error) {
        const retry = await supabase.auth.verifyOtp({ email: otpEmail, token: code, type: "email" });
        if (!retry.error) result = retry;
      }
      if (result.error) {
        setOtpError(friendlyOtpError(result.error.message));
        return;
      }
      if (!result.data.session && password) {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: otpEmail, password });
        if (signInError) {
          setMode("signin");
          setOtpEmail(null);
          setNotice("Email verified! Sign in with your email and password.");
          return;
        }
      }
      router.push("/app");
      router.refresh();
    } catch {
      setOtpError("Could not verify the code. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handleResendOtp() {
    if (busy || !otpEmail) return;
    setOtpError(null);
    setError(null);
    setBusy("resend");
    try {
      const supabase = createClient();
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: otpEmail,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (resendError) {
        setOtpError(friendlyOtpError(resendError.message));
        return;
      }
      setOtpCode("");
      setNotice(`A new 6-digit code was sent to ${otpEmail}.`);
    } catch {
      setOtpError("Could not resend the code. Please try again.");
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
      const supabase = createClient();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (oauthErr) {
        setNotice("Google sign-in isn't set up yet — use email instead.");
        setBusy(null);
      }
    } catch {
      setNotice("Google sign-in isn't set up yet — use email instead.");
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
      const supabase = createClient();
      const { error: guestErr } = await supabase.auth.signInAnonymously();
      if (guestErr) {
        setNotice("Guest sign-in isn't enabled yet — sign in with Google or email.");
        setBusy(null);
        return;
      }
      router.push("/app");
      router.refresh();
    } catch {
      setNotice("Guest sign-in isn't enabled yet — sign in with Google or email.");
      setBusy(null);
    }
  }

  const isSignup = mode === "signup";

  return (
    <div
      className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10 sm:px-6"
      style={{ background: "radial-gradient(900px 520px at 50% -10%, rgba(212,175,55,0.16), transparent 60%), #0c1424" }}
    >
      <main className="w-full max-w-[440px] rounded-[28px] border px-5 py-8 shadow-2xl sm:px-8 sm:py-10"
        style={{ background: "rgba(21,26,38,0.92)", borderColor: "#232c3e" }}>
        <div className="mx-auto grid h-[68px] w-[68px] place-items-center rounded-[20px] text-gold"
          style={{ background: "linear-gradient(145deg,#123524,#0a2317)", border: "1px solid rgba(212,175,55,0.45)" }} aria-hidden>
          <svg width="38" height="38" viewBox="0 0 24 24" fill="none">
            <path d="M12 2 21 12 12 22 3 12 12 2Z" stroke="currentColor" strokeWidth="1.6" />
            <path d="M12 7.5 16.5 12 12 16.5 7.5 12 12 7.5Z" fill="currentColor" />
          </svg>
        </div>
        <div className="mt-3 text-center text-[24px] font-extrabold tracking-wide" style={{ fontFamily: "var(--font-display)", color: "#eef2f7" }}>
          Play<span className="text-gold">Vault</span>
        </div>
        <h1 className="mt-6 text-center text-[26px] font-extrabold leading-tight" style={{ fontFamily: "var(--font-display)", color: "#eef2f7" }}>
          {otpEmail ? "Verify your email" : isSignup ? "Create your account" : branding.signin_heading || "Welcome back"}
        </h1>
        <p className="mt-2 text-center text-[14px] leading-relaxed" style={{ color: "#a7b2c3" }}>
          {otpEmail
            ? `Enter the 6-digit code sent to ${otpEmail}.`
            : isSignup
              ? "Join PlayVault to get your game accounts, bonuses and instant support."
              : branding.signin_subtext || "Sign in to continue to your games and support chat."}
        </p>

        {/* Mode toggle */}
        {!otpEmail && (
        <div className="mt-6 grid grid-cols-2 gap-1 rounded-2xl border p-1" style={{ background: "#0c1424", borderColor: "#232c3e" }} role="tablist" aria-label="Sign in or create account">
          {(
            [
              ["signin", "Sign in"],
              ["signup", "Create account"],
            ] as Array<[AuthMode, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => switchMode(value)}
              disabled={loading}
              className="rounded-xl py-2.5 text-[14px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60"
              style={
                mode === value
                  ? { background: "#d4af37", color: "#241a02" }
                  : { color: "#a7b2c3" }
              }
            >
              {label}
            </button>
          ))}
        </div>
        )}

        {notice && <div role="status" className="mt-5 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-gold">{notice}</div>}
        {error && <div role="alert" className="mt-5 rounded-xl border border-[#ff6b5e]/40 bg-[#ff6b5e]/10 px-4 py-3 text-sm text-[#ff6b5e]">{error}</div>}


        {otpEmail ? (
          <form
            className="mt-6 space-y-4"
            noValidate
            onSubmit={(e) => { e.preventDefault(); void handleVerifyOtp(); }}
          >
            <div>
              <label htmlFor="otp-code" className={labelCls} style={labelStyle}>Verification code</label>
              <div className={inputWrap} style={inputStyle}>
                <input
                  id="otp-code"
                  type="text"
                  value={otpCode}
                  onChange={(e) => {
                    const next = normalizeOtpCode(e.target.value);
                    setOtpCode(next);
                    setOtpError(null);
                    if (next.length === 6) void handleVerifyOtp(next);
                  }}
                  placeholder="123456"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  autoFocus
                  aria-invalid={!!otpError}
                  aria-describedby={otpError ? "err-otp" : undefined}
                  className="w-full min-w-0 bg-transparent text-center text-[24px] font-bold tracking-[0.45em] outline-none placeholder:text-[#6d7a8f]"
                  style={{ color: "#eef2f7" }}
                />
              </div>
              <FieldError id="err-otp" message={otpError ?? undefined} />
              <p className="mt-2 text-center text-[13px]" style={{ color: "#a7b2c3" }}>
                Didn&apos;t get the code? Check spam, or resend below.
              </p>
            </div>
            <button type="submit" disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-[15px] font-bold transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              style={{ background: "#d4af37", color: "#241a02" }}>
              {busy === "verify" ? "Verifying…" : "Verify code"}
            </button>
            <button type="button" onClick={() => void handleResendOtp()} disabled={loading}
              className="w-full rounded-2xl border py-3 text-[14px] font-semibold transition hover:border-gold/50 disabled:cursor-not-allowed disabled:opacity-60"
              style={{ borderColor: "#232c3e", color: "#eef2f7" }}>
              {busy === "resend" ? "Sending new code…" : "Resend code"}
            </button>
            <p className="text-center text-[14px]" style={{ color: "#a7b2c3" }}>
              Wrong email?{" "}
              <button type="button" disabled={loading}
                onClick={() => { setOtpEmail(null); setOtpCode(""); setOtpError(null); setNotice(null); setError(null); }}
                className="font-bold text-gold hover:underline disabled:opacity-60">
                Go back
              </button>
            </p>
          </form>
        ) : (
        <>
        <button type="button" onClick={handleGoogle} disabled={loading}
          className="mt-6 flex w-full items-center justify-center gap-3 rounded-2xl bg-white px-4 py-3.5 text-[15px] font-bold text-[#1f2937] shadow transition hover:bg-[#f3f4f6] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60">
          <svg width="20" height="20" viewBox="0 0 24 24" role="img" aria-label="Google">
            <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.1A12 12 0 0 0 12 24z" />
            <path fill="#FBBC05" d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28v-3.1H1.29a12 12 0 0 0 0 10.76l3.98-3.1z" />
            <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.98 11.98 0 0 0 12 0 12 12 0 0 0 1.29 6.62l3.98 3.1C6.22 6.88 8.87 4.77 12 4.77z" />
          </svg>
          {busy === "google" ? "Connecting to Google…" : "Continue with Google"}
        </button>

        <div className="my-6 flex items-center gap-3" aria-hidden>
          <span className="h-px flex-1" style={{ background: "#232c3e" }} />
          <span className="text-[12px] font-medium" style={{ color: "#6d7a8f" }}>
            {isSignup ? "or create account with email" : "or continue with email"}
          </span>
          <span className="h-px flex-1" style={{ background: "#232c3e" }} />
        </div>

        <form onSubmit={isSignup ? handleSignUp : handleSignIn} className="space-y-4" noValidate>
          {isSignup && (
            <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
              <div>
                <label htmlFor="signup-first-name" className={labelCls} style={labelStyle}>First name</label>
                <div className={inputWrap} style={inputStyle}>
                  <input id="signup-first-name" type="text" value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name" autoComplete="given-name"
                    aria-invalid={!!fieldErrors.firstName}
                    aria-describedby={fieldErrors.firstName ? "err-first-name" : undefined}
                    className="w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-[#6d7a8f]" style={{ color: "#eef2f7" }} />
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
                    className="w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-[#6d7a8f]" style={{ color: "#eef2f7" }} />
                </div>
                <FieldError id="err-last-name" message={fieldErrors.lastName} />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="login-email" className={labelCls} style={labelStyle}>Email address</label>
            <div className={inputWrap} style={inputStyle}>
              <span className="shrink-0" style={{ color: "#6d7a8f" }} aria-hidden>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
              </span>
              <input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" inputMode="email"
                aria-invalid={!!fieldErrors.email}
                aria-describedby={fieldErrors.email ? "err-email" : undefined}
                className="w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-[#6d7a8f]" style={{ color: "#eef2f7" }} />
            </div>
            <FieldError id="err-email" message={fieldErrors.email} />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <label htmlFor="login-password" className="text-[13px] font-semibold" style={labelStyle}>Password</label>
              {!isSignup && (
                <Link href="/forgot" className="text-[13px] font-medium text-text-muted hover:text-gold">Forgot password?</Link>
              )}
            </div>
            <div className={inputWrap} style={inputStyle}>
              <span className="shrink-0" style={{ color: "#6d7a8f" }} aria-hidden>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
              </span>
              <input id="login-password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder={isSignup ? "Create a password" : "Enter your password"}
                autoComplete={isSignup ? "new-password" : "current-password"}
                aria-invalid={!!fieldErrors.password}
                aria-describedby={fieldErrors.password ? "err-password" : undefined}
                className="w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-[#6d7a8f]" style={{ color: "#eef2f7" }} />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} className="shrink-0 p-1" style={{ color: "#6d7a8f" }}>
                {showPassword ? <EyeOffIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
              </button>
            </div>
            <FieldError id="err-password" message={fieldErrors.password} />
          </div>

          {isSignup && (
            <div>
              <label htmlFor="signup-confirm-password" className={labelCls} style={labelStyle}>Confirm password</label>
              <div className={inputWrap} style={inputStyle}>
                <span className="shrink-0" style={{ color: "#6d7a8f" }} aria-hidden>
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                </span>
                <input id="signup-confirm-password" type={showConfirm ? "text" : "password"} value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat your password" autoComplete="new-password"
                  aria-invalid={!!fieldErrors.confirmPassword}
                  aria-describedby={fieldErrors.confirmPassword ? "err-confirm" : undefined}
                  className="w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-[#6d7a8f]" style={{ color: "#eef2f7" }} />
                <button type="button" onClick={() => setShowConfirm((v) => !v)} aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"} className="shrink-0 p-1" style={{ color: "#6d7a8f" }}>
                  {showConfirm ? <EyeOffIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                </button>
              </div>
              <FieldError id="err-confirm" message={fieldErrors.confirmPassword} />
            </div>
          )}

          <button type="submit" disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-[15px] font-bold transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            style={{ background: "#d4af37", color: "#241a02" }}>
            {busy === "email"
              ? isSignup ? "Creating account…" : "Signing in…"
              : <>{isSignup ? "Create account" : "Sign in"}<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 12h15M13 5l7 7-7 7" /></svg></>}
          </button>
        </form>

        <p className="mt-5 text-center text-[14px]" style={{ color: "#a7b2c3" }}>
          {isSignup ? (
            <>Already have an account?{" "}
              <button type="button" onClick={() => switchMode("signin")} disabled={loading} className="font-bold text-gold hover:underline disabled:opacity-60">Sign in</button>
            </>
          ) : (
            <>New to PlayVault?{" "}
              <button type="button" onClick={() => switchMode("signup")} disabled={loading} className="font-bold text-gold hover:underline disabled:opacity-60">Create account</button>
            </>
          )}
        </p>

        {guestModeEnabled ? (
          <button type="button" onClick={handleGuest} disabled={loading}
            className="mt-4 w-full rounded-2xl border py-3 text-[14px] font-semibold transition hover:border-gold/50 disabled:cursor-not-allowed disabled:opacity-60"
            style={{ borderColor: "#232c3e", color: "#eef2f7" }}>
            {busy === "guest" ? "Entering as guest…" : "Continue as guest"}
          </button>
        ) : null}

        <p className="mt-6 text-center text-[12px] leading-relaxed" style={{ color: "#6d7a8f" }}>
          By continuing you agree to our <Link href="/terms" className="underline hover:text-gold">Terms</Link> and <Link href="/privacy" className="underline hover:text-gold">Privacy Policy</Link>.
        </p>
        </>
        )}
      </main>
    </div>
  );
}
