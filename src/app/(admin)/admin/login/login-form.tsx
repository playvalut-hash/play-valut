"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { adminSignIn } from "../../_actions";
import { EyeIcon, EyeOffIcon, ShieldIcon } from "@/components/icons";
import LoginBackground from "@/components/login-background";

/** Admin sign-in form. Posts to the adminSignIn server action. */
export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminSignIn({ email: email.trim(), password });
      if (!res.ok) {
        setError(res.error);
        setBusy(false);
        return;
      }
      router.replace("/admin");
      router.refresh();
    } catch {
      setError("Sign in failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div
      className="relative flex min-h-dvh items-center justify-center overflow-hidden px-3 py-4"
      style={{ background: "var(--color-near-black)" }}
    >
      <LoginBackground />
      <form
        onSubmit={onSubmit}
        className="relative z-10 w-full max-w-[320px] rounded-[20px] border px-5 py-5 shadow-[0_18px_60px_rgba(0,0,0,0.6)] backdrop-blur-md"
        style={{
          background: "color-mix(in srgb, var(--color-bg) 86%, transparent)",
          borderColor: "color-mix(in srgb, var(--color-gold) 28%, transparent)",
        }}
      >
        <div className="mb-4 flex items-center justify-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-gold/40 bg-gold/10 text-gold">
            <ShieldIcon className="h-5 w-5" />
          </span>
          <h1 className="text-[16px] font-bold text-text-primary">PlayVault Admin</h1>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {error}
          </div>
        )}

        <label className="mb-2.5 block">
          <span className="sr-only">Email</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="admin-focus w-full rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
            placeholder="Email"
          />
        </label>

        <label className="mb-3 block">
          <span className="sr-only">Password</span>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="admin-focus w-full rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 pr-10 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
              placeholder="Password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary"
            >
              {showPassword ? (
                <EyeOffIcon className="h-4 w-4" />
              ) : (
                <EyeIcon className="h-4 w-4" />
              )}
            </button>
          </div>
        </label>

        <button
          type="submit"
          disabled={busy}
          className="admin-focus w-full rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-gold-ink transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
