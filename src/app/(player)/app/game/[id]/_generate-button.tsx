"use client";

import { useFormStatus } from "react-dom";

/**
 * Generate-my-account submit with instant pending feedback: the tap
 * itself flips the label + spinner, the server redirect follows
 * (speed rule 2026-12-24).
 */
export default function GenerateButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gold py-4 text-base font-bold text-gold-ink shadow-[0_4px_20px_var(--color-gold-bg)] transition hover:brightness-110 active:scale-[0.99] min-h-[56px] disabled:opacity-70"
    >
      {pending ? (
        <>
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-black/30 border-t-black" />
          Creating your account…
        </>
      ) : (
        "Generate my account"
      )}
    </button>
  );
}
