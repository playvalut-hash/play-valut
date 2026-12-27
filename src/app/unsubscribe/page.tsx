import { createServiceClient } from "@/lib/supabase/service";

/** Token-driven page: never prerender. */
export const instant = false;

/**
 * Promotion-email unsubscribe (2026-12-26). The token comes from the
 * email footer / List-Unsubscribe header. GET shows a confirm button
 * (mail scanners prefetch links — a bare GET must not unsubscribe
 * anyone); POST (one-click List-Unsubscribe) and the button both land
 * here via the form action.
 */

async function unsubscribe(token: string): Promise<boolean> {
  if (!token || token.length < 16) return false;
  try {
    const svc = createServiceClient();
    const { data, error } = await svc
      .from("players")
      .update({ email_unsubscribed: true })
      .eq("unsubscribe_token", token)
      .select("id");
    if (error || !data || data.length === 0) return false;
    // Any queued promotion email for this player stops now.
    await svc
      .from("promotion_recipients")
      .update({ email_status: "unsubscribed" })
      .eq("player_id", (data[0] as { id: string }).id)
      .eq("email_status", "queued");
    return true;
  } catch {
    return false;
  }
}

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; done?: string }>;
}) {
  const { token = "", done } = await searchParams;

  async function confirm(formData: FormData) {
    "use server";
    const { redirect } = await import("next/navigation");
    const t = String(formData.get("token") ?? "");
    const ok = await unsubscribe(t);
    redirect(`/unsubscribe?done=${ok ? "1" : "0"}`);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-navy px-6">
      <div className="w-full max-w-md rounded-3xl border border-gold/30 bg-card-2 p-8 text-center">
        <p className="text-2xl font-extrabold text-gold">PlayVault</p>
        {done === "1" ? (
          <>
            <h1 className="mt-4 text-lg font-bold text-text-primary">
              You are unsubscribed
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">
              Promotion emails will no longer be sent to you. Support
              messages in your PlayVault chat still work as normal.
            </p>
          </>
        ) : done === "0" ? (
          <>
            <h1 className="mt-4 text-lg font-bold text-text-primary">
              Link not recognised
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">
              This unsubscribe link is invalid or has expired. Please use
              the link from the latest PlayVault email, or tell support in
              chat and we will stop promotion emails for you.
            </p>
          </>
        ) : (
          <>
            <h1 className="mt-4 text-lg font-bold text-text-primary">
              Stop promotion emails?
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">
              You will no longer receive PlayVault promotion emails.
              Important support messages in chat are not affected.
            </p>
            <form action={confirm} className="mt-6">
              <input type="hidden" name="token" value={token} />
              <button
                type="submit"
                className="rounded-full bg-gold px-6 py-2.5 text-sm font-bold text-gold-ink hover:opacity-90"
              >
                Unsubscribe
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
